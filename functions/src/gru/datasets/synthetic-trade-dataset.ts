import { v4 as uuidv4 } from "uuid";
import type { Market } from "kalshi-typescript";
import type { TradeRecord } from "../../types";
import { getHistoricalApi, getMarketApi } from "../../services/kalshi-service";
import {
  getMarketLiveOrHistorical,
  marketHasBinaryOutcome,
} from "../../services/kalshi-market-lookup";
import { fetchHistoricalCutoffTimestamps } from "../../services/kalshi-public-trades";
import { expandCryptoSeriesTickersForHarvest } from "../../services/kalshi-settled-markets-harvest";
import { createLogger } from "../../utils/logger";

const log = createLogger("synthetic-trade-dataset");

/** Kalshi 1m candlestick `period_interval` (see Market API). */
const CANDLE_PERIOD_1M = 1;

export interface SyntheticTradeDatasetOptions {
  /** Minutes before `close_time` for hypothetical YES entry. */
  entryMinutesBeforeClose: number;
  /** Taker fee per contract (dollars), single-sided YES buy. */
  takerFeePerContract: number;
  /** Extra seconds before entry to start candle window. */
  candleLookbackSeconds: number;
  throttleMsBetweenApiCalls: number;
}

const DEFAULT_OPTIONS: SyntheticTradeDatasetOptions = {
  entryMinutesBeforeClose: 10,
  takerFeePerContract: 0.01,
  candleLookbackSeconds: 120,
  throttleMsBetweenApiCalls: 150,
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function inferSeriesTickerForMarket(
  market: Market,
  candidates: string[],
): string | null {
  const t = market.ticker;
  let best: string | null = null;
  for (const c of candidates) {
    if (t === c || t.startsWith(`${c}-`)) {
      if (!best || c.length > best.length) best = c;
    }
  }
  return best;
}

function marketCloseUnixSec(m: Market): number | null {
  const raw = m.close_time;
  if (!raw) return null;
  const sec = Math.floor(Date.parse(raw) / 1000);
  return Number.isFinite(sec) ? sec : null;
}

function parsePriceDollars(raw: string | undefined): number | null {
  if (raw === undefined || raw === "") return null;
  const n = parseFloat(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 1) return null;
  return n;
}

async function yesPriceFromOneMinuteCandles(args: {
  seriesTicker: string;
  ticker: string;
  entryEndTs: number;
  lookbackSec: number;
  tradesCutoffTs: number;
}): Promise<number | null> {
  const startTs = Math.max(0, args.entryEndTs - args.lookbackSec);
  const endTs = args.entryEndTs;
  try {
    if (endTs < args.tradesCutoffTs) {
      const resp = await getHistoricalApi().getMarketCandlesticksHistorical(
        args.ticker,
        startTs,
        endTs,
        CANDLE_PERIOD_1M,
      );
      const sticks = resp.data.candlesticks ?? [];
      if (sticks.length === 0) return null;
      const last = sticks[sticks.length - 1]!;
      const raw = last.price?.close ?? last.price?.mean;
      return parsePriceDollars(raw ?? undefined);
    }
    const resp = await getMarketApi().getMarketCandlesticks(
      args.seriesTicker,
      args.ticker,
      startTs,
      endTs,
      CANDLE_PERIOD_1M,
      false,
    );
    const sticks = resp.data.candlesticks ?? [];
    if (sticks.length === 0) return null;
    const last = sticks[sticks.length - 1]!;
    return parsePriceDollars(last.price?.close_dollars);
  } catch (err) {
    log.debug("candlestick fetch failed", {
      ticker: args.ticker,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function settlementPnlYesOneContract(args: {
  yesPrice: number;
  fee: number;
  result: "yes" | "no";
}): number {
  const yesContracts = 1;
  const noContracts = 0;
  const totalCost = Math.round((args.yesPrice + args.fee) * 100) / 100;
  const payout = args.result === "yes" ? yesContracts : noContracts;
  return Math.round((payout - totalCost) * 100) / 100;
}

/**
 * Build one hypothetical YES trade from a settled market (for GRU training merge only).
 */
export async function buildSyntheticTradeRecordFromMarket(
  marketInput: Market,
  opts: Partial<SyntheticTradeDatasetOptions> = {},
  cached?: { tradesCutoffTs: number },
): Promise<TradeRecord | null> {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  let market = marketInput;
  if (marketInput.result !== "yes" && marketInput.result !== "no") {
    try {
      market = await getMarketLiveOrHistorical(marketInput.ticker);
    } catch {
      return null;
    }
  }

  if (!marketHasBinaryOutcome(market)) return null;
  const r = market.result;
  if (r !== "yes" && r !== "no") return null;

  const closeSec = marketCloseUnixSec(market);
  if (closeSec === null) return null;

  const entrySec = closeSec - o.entryMinutesBeforeClose * 60;
  if (entrySec <= 0) return null;

  const seriesTicker =
    inferSeriesTickerForMarket(market, expandCryptoSeriesTickersForHarvest()) ??
    market.ticker.split("-")[0] ??
    null;
  if (!seriesTicker) return null;

  const cutoffTs =
    cached?.tradesCutoffTs ??
    (await fetchHistoricalCutoffTimestamps()).tradesCreatedTs;
  await sleep(o.throttleMsBetweenApiCalls);

  const yesPrice =
    (await yesPriceFromOneMinuteCandles({
      seriesTicker,
      ticker: market.ticker,
      entryEndTs: entrySec,
      lookbackSec: o.candleLookbackSeconds,
      tradesCutoffTs: cutoffTs,
    })) ?? parsePriceDollars(market.yes_ask_dollars);

  if (yesPrice === null) return null;

  const fee = o.takerFeePerContract;
  const totalFees = fee;
  const totalCost = Math.round((yesPrice + fee) * 100) / 100;
  const pnl = settlementPnlYesOneContract({
    yesPrice,
    fee,
    result: r,
  });

  const createdAt = new Date(entrySec * 1000).toISOString();
  const id = `synthetic-${market.ticker}-${createdAt}`;

  const trade: TradeRecord = {
    id,
    ticker: market.ticker,
    title: `${market.yes_sub_title ?? market.ticker} (synthetic)`,
    strategy: "synthetic-kalshi-settled",
    entryReason: "synthetic-kalshi-tape",
    yesOrderId: `syn-yes-${uuidv4()}`,
    noOrderId: `syn-no-${uuidv4()}`,
    yesPrice,
    noPrice: Math.max(0, Math.min(1, 1 - yesPrice)),
    yesContracts: 1,
    noContracts: 0,
    totalCost,
    totalFees,
    edgePct: 0,
    status: "settled",
    pnl,
    settledAt: market.settlement_ts ?? market.close_time ?? createdAt,
    marketCloseAt: market.close_time ?? null,
    createdAt,
    synthetic: true,
    combinedSpreadAtEntry: 0,
    directionalSpreadAtEntry: 0,
    volumeAtEntry: parseFloat(market.volume_fp || "0") || 0,
  };

  return trade;
}

export async function buildSyntheticTradeRecordsFromMarkets(
  markets: Market[],
  opts: Partial<SyntheticTradeDatasetOptions> & {
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<{ trades: TradeRecord[]; skipped: number }> {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const cutoff = await fetchHistoricalCutoffTimestamps();
  const cached = { tradesCutoffTs: cutoff.tradesCreatedTs };
  const trades: TradeRecord[] = [];
  let skipped = 0;
  let i = 0;
  for (const m of markets) {
    i++;
    opts.onProgress?.(i, markets.length);
    const row = await buildSyntheticTradeRecordFromMarket(m, o, cached);
    if (row) trades.push(row);
    else skipped++;
    await sleep(o.throttleMsBetweenApiCalls);
  }
  return { trades, skipped };
}

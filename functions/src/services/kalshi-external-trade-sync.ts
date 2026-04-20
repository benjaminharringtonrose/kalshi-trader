import { v4 as uuidv4 } from "uuid";
import type { Fill } from "kalshi-typescript";
import { getPortfolioApi } from "./kalshi-client";
import { getMarketLiveOrHistorical } from "./kalshi-market-lookup";
import type { TradeRecord } from "../types";
import {
  loadKnownKalshiOrderIdsForSync,
  loadTradesForTicker,
  saveTradeIfOrderIdUnused,
  updateTrade,
} from "../persistence/firestore-persistence";
import { createLogger } from "../utils/logger";
import { config } from "../config";

const log = createLogger("kalshi-external-sync");

const PAGE_LIMIT = 100;
const STRATEGY = "kalshi-app";

/** Lookback for one-shot `sync_kalshi_app_trades` (HTTPS / app button). Engine sync uses env default. */
export const KALSHI_APP_MANUAL_SYNC_LOOKBACK_HOURS = 2;

function toNum(value: string | number | undefined | null): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function optionalSubaccount(): number | undefined {
  const raw = process.env.KALSHI_SUBACCOUNT?.trim();
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** Earliest fill timestamp to request from Kalshi (Unix seconds). */
function minTsFromLookbackHours(lookbackHours: number): number {
  const sec = Math.floor(Date.now() / 1000);
  return Math.max(0, sec - Math.max(1, lookbackHours) * 3600);
}

export async function fetchFillsSince(
  minTsSec: number,
  subaccount?: number,
): Promise<Fill[]> {
  const api = getPortfolioApi();
  const fills: Fill[] = [];
  let cursor: string | undefined;
  for (;;) {
    const response = await api.getFills(
      undefined,
      undefined,
      minTsSec,
      undefined,
      PAGE_LIMIT,
      cursor,
      subaccount,
    );
    fills.push(...(response.data.fills ?? []));
    const next = response.data.cursor?.trim();
    if (!next) break;
    cursor = next;
  }
  return fills;
}

function normOrderId(id: string | undefined): string {
  return (id ?? "").trim();
}

export function collectKnownOrderIds(trades: TradeRecord[]): Set<string> {
  const s = new Set<string>();
  for (const t of trades) {
    const y = normOrderId(t.yesOrderId);
    const n = normOrderId(t.noOrderId);
    if (y) s.add(y);
    if (n) s.add(n);
  }
  return s;
}

/**
 * Avoid importing a fill we already represent: legacy rows without order ids, or any
 * settled row with the same ticker / side / size / cost (Kalshi-only duplicate).
 */
export function isFingerprintDuplicate(
  trades: TradeRecord[],
  ticker: string,
  side: "yes" | "no",
  contracts: number,
  totalCost: number,
): boolean {
  for (const t of trades) {
    if (t.ticker !== ticker) continue;
    const tContracts = side === "yes" ? t.yesContracts : t.noContracts;
    if (tContracts <= 0) continue;
    if (Math.abs(tContracts - contracts) > 0.0001) continue;
    if (Math.abs(t.totalCost - totalCost) > 0.05) continue;
    const oid =
      side === "yes" ? normOrderId(t.yesOrderId) : normOrderId(t.noOrderId);
    if (!oid) return true;
    if (t.status === "settled") return true;
  }
  return false;
}

function marketHasBinaryResult(market: {
  status?: string;
  result?: string | null;
}): market is typeof market & { result: "yes" | "no" } {
  const settled =
    market.status === "finalized" ||
    market.status === "determined" ||
    (market.result !== undefined &&
      market.result !== null &&
      market.result !== "");
  const r = market.result;
  return settled && (r === "yes" || r === "no");
}

function settlementPnlForTrade(
  trade: Pick<
    TradeRecord,
    "yesContracts" | "noContracts" | "totalCost"
  >,
  result: "yes" | "no",
): number {
  const payout = result === "yes" ? trade.yesContracts : trade.noContracts;
  return Math.round((payout - trade.totalCost) * 100) / 100;
}

/**
 * Aggregate buy fills for one order (manual app entries are buys opening risk).
 */
export function aggregateBuyFillsForOrder(fills: Fill[]): {
  ticker: string;
  side: "yes" | "no";
  contracts: number;
  gross: number;
  fees: number;
  createdAt: string;
} | null {
  const buys = fills.filter((f) => f.action === "buy");
  if (buys.length === 0) return null;
  const first = buys[0]!;
  const ticker = first.ticker || first.market_ticker;
  const side = first.side as "yes" | "no";
  let contracts = 0;
  let gross = 0;
  let fees = 0;
  let minTime = "";
  for (const f of buys) {
    if (f.side !== side) continue;
    const c = toNum(f.count_fp);
    const price =
      f.side === "yes" ? toNum(f.yes_price_dollars) : toNum(f.no_price_dollars);
    contracts += c;
    gross += c * price;
    fees += toNum(f.fee_cost);
    const ts = f.created_time ?? "";
    if (!minTime || (ts && ts < minTime)) minTime = ts;
  }
  if (contracts <= 0) return null;
  return {
    ticker,
    side,
    contracts,
    gross,
    fees,
    createdAt: minTime || new Date().toISOString(),
  };
}

async function buildTradeRecordFromOrder(
  orderId: string,
  agg: NonNullable<ReturnType<typeof aggregateBuyFillsForOrder>>,
): Promise<TradeRecord> {
  const market = await getMarketLiveOrHistorical(agg.ticker);
  const title = market.yes_sub_title
    ? `${market.yes_sub_title} / ${market.no_sub_title}`
    : (market.title ?? agg.ticker);

  const price = agg.gross / agg.contracts;
  const totalCost = Math.round((agg.gross + agg.fees) * 100) / 100;
  const totalFees = Math.round(agg.fees * 100) / 100;

  const yesOrderId = agg.side === "yes" ? orderId : "";
  const noOrderId = agg.side === "no" ? orderId : "";
  const yesContracts = agg.side === "yes" ? agg.contracts : 0;
  const noContracts = agg.side === "no" ? agg.contracts : 0;
  const yesPrice = agg.side === "yes" ? price : 0;
  const noPrice = agg.side === "no" ? price : 0;

  const base: Omit<TradeRecord, "status" | "pnl" | "settledAt"> = {
    id: uuidv4(),
    ticker: agg.ticker,
    title,
    strategy: STRATEGY,
    entryReason: "Imported from Kalshi account fills",
    yesOrderId,
    noOrderId,
    yesPrice,
    noPrice,
    yesContracts,
    noContracts,
    totalCost,
    totalFees,
    edgePct: 0,
    marketCloseAt: market.close_time ?? null,
    createdAt: agg.createdAt,
    paperTrade: false,
    external: true,
  };

  if (marketHasBinaryResult(market)) {
    const result = market.result;
    const pnl = settlementPnlForTrade(
      { yesContracts, noContracts, totalCost },
      result,
    );
    const settledAt = new Date().toISOString();
    return {
      ...base,
      status: "settled",
      pnl,
      settledAt,
    };
  }

  return {
    ...base,
    status: "open",
    pnl: null,
    settledAt: null,
  };
}

export interface SyncKalshiAppTradesResult {
  imported: number;
  settledFromSells: number;
  partialFromSells: number;
  skippedAlreadyTracked: number;
  skippedNoBuyFills: number;
  skippedLikelyDuplicate: number;
  errors: number;
}

export type SyncKalshiAppTradesOptions = {
  /** When true (e.g. HTTPS `sync_kalshi_app_trades`), run even if `SYNC_KALSHI_APP_TRADES` is false. */
  ignoreConfig?: boolean;
  /** Overrides `SYNC_KALSHI_APP_TRADES_LOOKBACK_HOURS` for this run (minimum 1 hour). */
  lookbackHours?: number;
};

/**
 * Inserts Firestore `trades` for Kalshi **buy** fills whose `order_id` is not
 * already linked to a stored trade. Uses the Portfolio fills API (same account as API keys).
 */
export async function syncKalshiAppTradesFromApi(
  options?: SyncKalshiAppTradesOptions,
): Promise<SyncKalshiAppTradesResult> {
  const out: SyncKalshiAppTradesResult = {
    imported: 0,
    settledFromSells: 0,
    partialFromSells: 0,
    skippedAlreadyTracked: 0,
    skippedNoBuyFills: 0,
    skippedLikelyDuplicate: 0,
    errors: 0,
  };

  if (config.paperTrade) {
    return out;
  }

  if (!options?.ignoreConfig && !config.syncKalshiAppTrades) {
    return out;
  }

  const known = await loadKnownKalshiOrderIdsForSync();
  const tickerTradesCache = new Map<string, TradeRecord[]>();

  async function tradesForTicker(ticker: string): Promise<TradeRecord[]> {
    let rows = tickerTradesCache.get(ticker);
    if (!rows) {
      rows = await loadTradesForTicker(ticker);
      tickerTradesCache.set(ticker, rows);
    }
    return rows;
  }

  const lookbackHours = Math.max(
    1,
    options?.lookbackHours ?? config.syncKalshiAppTradesLookbackHours,
  );
  const minTs = minTsFromLookbackHours(lookbackHours);
  let fills: Fill[];
  try {
    fills = await fetchFillsSince(minTs, optionalSubaccount());
  } catch (err) {
    log.warn("Kalshi fills fetch failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    out.errors += 1;
    return out;
  }

  const byOrder = new Map<string, Fill[]>();
  for (const f of fills) {
    const oid = f.order_id;
    const arr = byOrder.get(oid) ?? [];
    arr.push(f);
    byOrder.set(oid, arr);
  }

  const sellFills = fills
    .filter((f) => f.action === "sell")
    .sort((a, b) => {
      const at = a.created_time ?? "";
      const bt = b.created_time ?? "";
      return at.localeCompare(bt);
    });
  const touchedTickerSide = new Set<string>();
  for (const fill of sellFills) {
    const ticker = (fill.ticker || fill.market_ticker || "").trim();
    const side = fill.side === "yes" || fill.side === "no" ? fill.side : null;
    if (!ticker || side === null) continue;
    const soldContracts = toNum(fill.count_fp);
    if (soldContracts <= 0) continue;
    const sellPrice =
      side === "yes"
        ? toNum(fill.yes_price_dollars)
        : toNum(fill.no_price_dollars);
    const sellFee = toNum(fill.fee_cost);
    if (sellPrice <= 0) continue;
    const key = `${ticker}|${side}`;
    if (!touchedTickerSide.has(key)) {
      await tradesForTicker(ticker);
      touchedTickerSide.add(key);
    }
    const tickerTrades = await tradesForTicker(ticker);
    const open = tickerTrades
      .filter((t) => t.status === "open" || t.status === "partial")
      .filter((t) => (side === "yes" ? t.yesContracts : t.noContracts) > 0)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (open.length === 0) continue;

    let remainingSell = soldContracts;
    for (const trade of open) {
      if (remainingSell <= 0) break;
      const sideContracts = side === "yes" ? trade.yesContracts : trade.noContracts;
      if (sideContracts <= 0) continue;
      const alloc = Math.min(sideContracts, remainingSell);
      if (alloc <= 0) continue;
      remainingSell -= alloc;

      const beforeTotalContracts = trade.yesContracts + trade.noContracts;
      if (beforeTotalContracts <= 0) continue;
      const entryCostAlloc = (trade.totalCost * alloc) / beforeTotalContracts;
      const entryFeesAlloc = (trade.totalFees * alloc) / beforeTotalContracts;
      const exitProceeds = alloc * sellPrice - sellFee * (alloc / soldContracts);
      const realizedPnl =
        Math.round((exitProceeds - entryCostAlloc) * 100) / 100;
      const nextYes =
        side === "yes"
          ? Math.max(0, trade.yesContracts - alloc)
          : trade.yesContracts;
      const nextNo =
        side === "no"
          ? Math.max(0, trade.noContracts - alloc)
          : trade.noContracts;
      const fullyClosed = nextYes + nextNo <= 0.0001;
      const settledAt = fill.created_time ?? new Date().toISOString();
      if (fullyClosed) {
        const priorPnl = trade.pnl ?? 0;
        const nextPnl = Math.round((priorPnl + realizedPnl) * 100) / 100;
        await updateTrade(trade.id, {
          status: "settled",
          settledAt,
          pnl: nextPnl,
          entryReason: `${trade.entryReason ?? ""}${trade.entryReason ? " | " : ""}closed via Kalshi app sync`,
        });
        trade.status = "settled";
        trade.settledAt = settledAt;
        trade.pnl = nextPnl;
        out.settledFromSells++;
      } else {
        const priorPnl = trade.pnl ?? 0;
        const nextPnl = Math.round((priorPnl + realizedPnl) * 100) / 100;
        const nextTotalCost = Math.max(0, trade.totalCost - entryCostAlloc);
        const nextTotalFees = Math.max(0, trade.totalFees - entryFeesAlloc);
        await updateTrade(trade.id, {
          status: "partial",
          yesContracts: Math.round(nextYes * 10000) / 10000,
          noContracts: Math.round(nextNo * 10000) / 10000,
          totalCost: Math.round(nextTotalCost * 100) / 100,
          totalFees: Math.round(nextTotalFees * 100) / 100,
          pnl: nextPnl,
          entryReason: `${trade.entryReason ?? ""}${trade.entryReason ? " | " : ""}partially closed via Kalshi app sync`,
        });
        trade.status = "partial";
        trade.yesContracts = Math.round(nextYes * 10000) / 10000;
        trade.noContracts = Math.round(nextNo * 10000) / 10000;
        trade.totalCost = Math.round(nextTotalCost * 100) / 100;
        trade.totalFees = Math.round(nextTotalFees * 100) / 100;
        trade.pnl = nextPnl;
        out.partialFromSells++;
      }
    }
  }

  for (const [orderId, orderFills] of byOrder) {
    const oid = normOrderId(orderId);
    if (!oid) continue;
    if (known.has(oid)) {
      out.skippedAlreadyTracked++;
      continue;
    }
    const agg = aggregateBuyFillsForOrder(orderFills);
    if (!agg) {
      out.skippedNoBuyFills++;
      continue;
    }

    const provisionalCost = Math.round((agg.gross + agg.fees) * 100) / 100;
    if (
      isFingerprintDuplicate(
        await tradesForTicker(agg.ticker),
        agg.ticker,
        agg.side,
        agg.contracts,
        provisionalCost,
      )
    ) {
      out.skippedLikelyDuplicate++;
      continue;
    }

    try {
      const record = await buildTradeRecordFromOrder(oid, agg);
      const saved = await saveTradeIfOrderIdUnused(record);
      if (saved === "skipped") {
        out.skippedAlreadyTracked++;
        continue;
      }
      if (normOrderId(record.yesOrderId)) known.add(normOrderId(record.yesOrderId));
      if (normOrderId(record.noOrderId)) known.add(normOrderId(record.noOrderId));
      out.imported++;
      log.info("Imported Kalshi app trade", {
        orderId: oid,
        ticker: record.ticker,
        side: agg.side,
        status: record.status,
      });
    } catch (err) {
      out.errors++;
      log.warn("Failed to import Kalshi order", {
        orderId: oid,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return out;
}

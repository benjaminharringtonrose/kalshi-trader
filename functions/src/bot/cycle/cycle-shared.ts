/**
 * Helpers shared by `full-cycle`, `idle-heavy`, and `idle-minimal`. Everything
 * here is `runTradingCycle`-private — kept synchronous-by-default, no top-level
 * I/O, and stateless except for the `coinbaseService` singleton (which mirrors
 * the previous module-level cache).
 *
 * Each helper has a clear, narrow signature so the mode handlers read top to
 * bottom without ambient shared state.
 */
import { v4 as uuidv4 } from "uuid";
import { config } from "../../config";
import {
  getMarketApi,
  getPortfolioApi,
} from "../../services/kalshi-client";
import { getMarketLiveOrHistorical } from "../../services/kalshi-market-lookup";
import { validateGetMarketResponse } from "../../services/kalshi-response-validation";
import {
  fetchOpenMarkets,
  tradeableMarketsForActiveStrategies,
  fetchOrderbooksForMarkets,
  fetchOrderbookWithRetry,
  type MarketCandidate,
} from "../market/scanner";
import { evaluateLossStreakPause } from "../policy/loss-streak-pause";
import { buildScannedMarket } from "../market/scanned-market";
import { CoinbaseService } from "../../services/coinbase-service";
import {
  loadCycleTradesBundle,
  loadPriceHistoryDoc,
  loadTradesForTradingCycle,
  savePriceHistory,
  savePosition,
  updateTradesBatch,
  addAlerts,
  type RiskOverridesByMarket,
} from "../../persistence/firestore-persistence";
import type {
  PersistedState,
  TradeRecord,
  ScannedMarket,
  PriceSnapshot,
  SpotSnapshot,
} from "../../types";
import { mapWithConcurrency } from "../../utils/concurrency";
import {
  hasPlaceholderMarketTitle,
  marketDisplayTitle,
} from "../../utils/market-title";
import {
  etDayPrefix,
  sumSettledPnlForEtDay,
  ymdInEastern,
} from "../../utils/pnl";
import { isExternalTrade } from "../../utils/trade-filters";
import { createLogger } from "../../utils/logger";
import type { RiskManager } from "../policy/risk";
import type { CycleContext } from "./context";
import { enrichTradesSpotAtEntry, tradeNeedsSpotEntryBackfill } from "./trade-spot-entry-enrichment";

export { checkSettlements } from "../settlement/live-settlement";

const log = createLogger("trading-engine");

/** Parallel Firestore load+save per ticker; cap avoids hammering quotas on wide scans. */
const PRICE_HISTORY_FIRESTORE_CONCURRENCY = 8;

/** Parallel Kalshi market + orderbook fetches for entry-hours idle path (open positions). */
const ENTRY_HOURS_IDLE_TICKER_FETCH_CONCURRENCY = 4;

/** Parallel Kalshi market title lookups; throttle lives in `market-lookup`. */
const TITLE_BACKFILL_FETCH_CONCURRENCY = 4;

export function assetPrefixFromTicker(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  return first.replace(/\d+[Mm]$/, "") || first;
}

/** Bot-wide risk limits (cash limits and caps are not read from per-market overrides). */
export function riskCfgForTicker(): {
  maxPositionSize: number;
  maxOpenPositions: number;
  dailyLossLimit: number;
  totalCapitalLimit: number;
} {
  return {
    maxPositionSize: config.risk.maxPositionSize,
    maxOpenPositions: config.risk.maxOpenPositions,
    dailyLossLimit: config.risk.dailyLossLimit,
    totalCapitalLimit: config.risk.totalCapitalLimit,
  };
}

export function dailyRealizedPnlByPrefix(
  trades: TradeRecord[],
): Map<string, number> {
  const today = etDayPrefix();
  const out = new Map<string, number>();
  for (const t of trades) {
    if (t.status !== "settled" || t.pnl === null || !t.settledAt) continue;
    if (ymdInEastern(t.settledAt) !== today) continue;
    if (isExternalTrade(t)) continue;
    const p = assetPrefixFromTicker(t.ticker);
    out.set(p, (out.get(p) ?? 0) + t.pnl);
  }
  return out;
}

/** Firestore may still list legacy `momentum` after strategy rename. */
export function normalizeEnabledStrategies(ids: string[] | undefined): string[] {
  const base = ids?.length ? ids : ["custom"];
  return base.map((id) => (id === "momentum" ? "custom" : id));
}

let coinbaseService: CoinbaseService | null = null;

export function getCoinbaseService(): CoinbaseService | null {
  if (!config.coinbase.enabled) return null;
  if (!coinbaseService) coinbaseService = new CoinbaseService();
  return coinbaseService;
}

async function fetchCoinbaseSpotMap(
  cb: CoinbaseService | null,
  candidates: MarketCandidate[],
  errorContext: string,
): Promise<Map<string, SpotSnapshot> | undefined> {
  if (!cb) return undefined;
  try {
    const prefixes = [
      ...new Set(
        candidates.map((c) => assetPrefixFromTicker(c.market.ticker)),
      ),
    ];
    return await cb.buildSpotDataMap(prefixes);
  } catch (err) {
    log.warn(errorContext, {
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
}

export function fetchCoinbaseSpotMapForFullCycle(
  cb: CoinbaseService | null,
  candidates: MarketCandidate[],
): Promise<Map<string, SpotSnapshot> | undefined> {
  return fetchCoinbaseSpotMap(
    cb,
    candidates,
    "Coinbase spot data fetch failed, continuing without",
  );
}

export function fetchCoinbaseSpotMapForEntryHoursIdle(
  cb: CoinbaseService | null,
  candidates: MarketCandidate[],
): Promise<Map<string, SpotSnapshot> | undefined> {
  return fetchCoinbaseSpotMap(
    cb,
    candidates,
    "Coinbase spot data fetch failed (entry-hours idle)",
  );
}

/**
 * Early fills can carry placeholder labels (`Target Price: TBD` or ticker fallback).
 * Backfill open-trade / open-position titles once Kalshi later exposes concrete strikes.
 */
export async function backfillOpenTitlesFromMarketData(
  riskManager: RiskManager,
  trades: TradeRecord[],
  dryRun: boolean,
): Promise<void> {
  if (dryRun) return;

  const openTrades = trades.filter(
    (t) =>
      (t.status === "open" ||
        t.status === "partial" ||
        t.status === "pending") &&
      hasPlaceholderMarketTitle(t.ticker, t.title),
  );
  const openPositions = riskManager
    .getPositions()
    .filter((p) => hasPlaceholderMarketTitle(p.ticker, p.title));

  const tickers = [
    ...new Set([
      ...openTrades.map((t) => t.ticker),
      ...openPositions.map((p) => p.ticker),
    ]),
  ];
  if (tickers.length === 0) return;

  // Parallelize per-ticker market lookups (cache + rate-limit are shared in
  // `kalshi-market-lookup`, so concurrency here only buys us better
  // throughput on the cold path).
  const resolvedRows = await mapWithConcurrency(
    tickers,
    TITLE_BACKFILL_FETCH_CONCURRENCY,
    async (ticker): Promise<[string, string] | null> => {
      try {
        const market = await getMarketLiveOrHistorical(ticker);
        const nextTitle = marketDisplayTitle(market, ticker);
        if (hasPlaceholderMarketTitle(ticker, nextTitle)) return null;
        return [ticker, nextTitle];
      } catch (err) {
        log.debug("Title backfill skipped (market lookup failed)", {
          ticker,
          error: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    },
  );
  const resolvedTitleByTicker = new Map<string, string>();
  for (const row of resolvedRows) {
    if (row) resolvedTitleByTicker.set(row[0], row[1]);
  }
  if (resolvedTitleByTicker.size === 0) return;

  let updatedTrades = 0;
  const tradePatchBatch: Array<{ id: string; patch: { title: string } }> = [];
  for (const trade of openTrades) {
    const nextTitle = resolvedTitleByTicker.get(trade.ticker);
    if (!nextTitle || trade.title === nextTitle) continue;
    tradePatchBatch.push({ id: trade.id, patch: { title: nextTitle } });
    trade.title = nextTitle;
    updatedTrades++;
  }
  if (tradePatchBatch.length > 0) {
    await updateTradesBatch(tradePatchBatch);
  }

  const currentPositions = riskManager.getPositions();
  let updatedPositions = 0;
  const patchedPositions = currentPositions.map((pos) => {
    const nextTitle = resolvedTitleByTicker.get(pos.ticker);
    if (!nextTitle || pos.title === nextTitle) return pos;
    updatedPositions++;
    return { ...pos, title: nextTitle };
  });
  if (updatedPositions > 0) {
    await Promise.all(
      patchedPositions.map((pos, i) => {
        const prev = currentPositions[i];
        if (prev && prev.title !== pos.title) {
          return savePosition(pos);
        }
        return Promise.resolve();
      }),
    );
    riskManager.setPositions(patchedPositions);
  }

  if (updatedTrades > 0 || updatedPositions > 0) {
    log.info("Backfilled placeholder market titles", {
      updatedTrades,
      updatedPositions,
      tickersChecked: tickers.length,
    });
  }
}

/**
 * Kalshi open markets + orderbooks only (no Coinbase / strategy evaluation).
 * During hard-blocked entry hours the trading loop skips the full cycle, but the
 * dashboard still needs current scanned markets (titles/strikes) for 15m windows.
 */
export async function fetchScannedMarketsForDashboardSnapshot(): Promise<
  ScannedMarket[]
> {
  let allMarkets: Awaited<ReturnType<typeof fetchOpenMarkets>>;
  try {
    allMarkets = await fetchOpenMarkets();
  } catch (err) {
    log.warn("Dashboard snapshot: fetch open markets failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
  const filtered = tradeableMarketsForActiveStrategies(allMarkets);
  const candidates = await fetchOrderbooksForMarkets(filtered);
  return candidates.map((c) => buildScannedMarket(c));
}

export async function buildPriceHistoryMap(
  candidates: MarketCandidate[],
): Promise<{
  priceHistoryMap: Map<string, PriceSnapshot[]>;
  peakRoiByTicker: Map<string, number | null>;
}> {
  const map = new Map<string, PriceSnapshot[]>();
  const peakRoiByTicker = new Map<string, number | null>();
  const now = Date.now();

  const eligible = candidates.filter(
    (c) => c.orderbook.bestYesBid && c.orderbook.bestNoBid,
  );

  const rows = await mapWithConcurrency(
    eligible,
    PRICE_HISTORY_FIRESTORE_CONCURRENCY,
    async ({ market, orderbook }) => {
      const bestYesBid = orderbook.bestYesBid!;
      const bestNoBid = orderbook.bestNoBid!;
      const { snapshots: existing, peakRoiPct } = await loadPriceHistoryDoc(
        market.ticker,
      );
      const snapshot: PriceSnapshot = {
        bestYesBid: bestYesBid.price,
        bestNoBid: bestNoBid.price,
        impliedYesAsk: 1.0 - bestNoBid.price,
        impliedNoAsk: 1.0 - bestYesBid.price,
        timestamp: now,
      };

      existing.push(snapshot);
      const trimmed = existing.length > 20 ? existing.slice(-20) : existing;
      await savePriceHistory(market.ticker, trimmed);
      return { ticker: market.ticker, trimmed, peakRoiPct };
    },
  );

  for (const row of rows) {
    map.set(row.ticker, row.trimmed);
    peakRoiByTicker.set(row.ticker, row.peakRoiPct);
  }

  return { priceHistoryMap: map, peakRoiByTicker };
}

/** Minimal `MarketCandidate[]` for open-position tickers (entry-hours idle path). */
export async function fetchMarketCandidatesForTickers(
  tickers: string[],
): Promise<MarketCandidate[]> {
  const seen = new Set<string>();
  const unique = tickers.filter((t) => {
    if (seen.has(t)) return false;
    seen.add(t);
    return true;
  });

  const rows = await mapWithConcurrency(
    unique,
    ENTRY_HOURS_IDLE_TICKER_FETCH_CONCURRENCY,
    async (ticker): Promise<MarketCandidate | null> => {
      try {
        const resp = await getMarketApi().getMarket(ticker);
        const { market } = validateGetMarketResponse(resp.data);
        const orderbook = await fetchOrderbookWithRetry(ticker);
        return { market, orderbook };
      } catch (err) {
        log.warn("Failed to load market/orderbook for entry-hours idle path", {
          ticker,
          error: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    },
  );

  return rows.filter((c): c is MarketCandidate => c !== null);
}

/** Live mode: Kalshi cash balance for `riskManager.getStatus()`. Does not throw. */
export async function refreshKalshiBalanceIfLive(
  riskManager: RiskManager,
): Promise<void> {
  if (config.paperTrade) return;
  try {
    const bal = await getPortfolioApi().getBalance();
    riskManager.setKalshiBalance(bal.data.balance);
  } catch (err) {
    log.warn("Failed to fetch Kalshi balance", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export function syncDailyNetRealizedPnlFromTrades(
  state: PersistedState,
  trades: TradeRecord[],
): void {
  state.dailyNetRealizedPnl = sumSettledPnlForEtDay(trades, undefined, {
    excludeExternal: true,
  });
}

export async function maybePauseForLossStreak(
  state: PersistedState,
  riskManager: RiskManager,
  trades: TradeRecord[],
): Promise<void> {
  if (
    !config.risk.lossStreakPauseEnabled ||
    (riskManager.isPaused() && !state.pausedByEntryHours)
  ) {
    return;
  }
  const minLosses = config.risk.lossStreakMinLosses;
  const windowMs = config.risk.lossStreakWindowMinutes * 60_000;
  const maxRollingLossAmount = config.risk.lossStreakMaxLossAmount;
  if ((minLosses < 1 && maxRollingLossAmount <= 0) || windowMs < 60_000) return;
  const {
    lossCount,
    rollingLossAmount,
    countTriggered,
    amountTriggered,
    shouldPause,
    sampleTickers,
  } = evaluateLossStreakPause(trades, {
    nowMs: Date.now(),
    windowMs,
    minLosses,
    maxRollingLossAmount,
    isPaperMode: config.paperTrade,
    settledAfterMs: state.lossStreakResumeAfterMs,
  });

  if (!shouldPause) return;

  state.pausedByEntryHours = false;
  state.lossStreakPausedAtMs = Date.now();
  riskManager.setPaused(true);
  const sample =
    sampleTickers.length > 0 ? ` (${sampleTickers.join(", ")})` : "";
  await addAlerts([
    {
      id: uuidv4(),
      severity: "critical",
      message: `Loss-streak auto-pause: ${lossCount} losses/$${rollingLossAmount.toFixed(2)} in ${config.risk.lossStreakWindowMinutes} min (need ≥${minLosses} losses or ≥$${maxRollingLossAmount.toFixed(2)} loss; triggered: ${countTriggered ? "count" : ""}${countTriggered && amountTriggered ? "+" : ""}${amountTriggered ? "amount" : ""})${sample}`,
      timestamp: new Date().toISOString(),
    },
  ]);
}

/** Dedupe trade rows by id (later lists win). */
export function unionTradesById(...lists: TradeRecord[][]): TradeRecord[] {
  const m = new Map<string, TradeRecord>();
  for (const list of lists) {
    for (const t of list) m.set(t.id, t);
  }
  return [...m.values()];
}

/**
 * Parallel Firestore load for risk-window trades + GRU prior tail. Sets `ctx.trades`
 * and `ctx.aiPriorTrades` (empty array when AI disabled).
 */
export async function loadCycleTradesWithAiContext(ctx: CycleContext): Promise<void> {
  const aiPriorCount = Math.max(0, config.aiModel.sequenceLength - 1);
  const needAiTail = config.aiModel.enabled && aiPriorCount > 0;

  if (needAiTail) {
    const bundle = await loadCycleTradesBundle(
      ctx.tradesSinceIso,
      aiPriorCount,
    );
    ctx.trades = bundle.cycleTrades;
    ctx.aiPriorTrades = bundle.aiPriorTrades;
  } else {
    ctx.trades = await loadTradesForTradingCycle(ctx.tradesSinceIso);
    ctx.aiPriorTrades = [];
  }
}

/**
 * Coinbase backfill of spot-at-entry fields on trades already in memory; persists
 * patches in one batch (no Firestore re-read).
 */
export async function maybeBackfillSpotEntryFieldsOnCycleTrades(
  ctx: CycleContext,
): Promise<void> {
  if (!config.aiModel.spotEntryCycleBackfill || !config.coinbase.enabled) {
    return;
  }
  const cb = getCoinbaseService();
  if (!cb) return;

  const union = unionTradesById(ctx.trades, ctx.aiPriorTrades ?? []);
  const targets = union.filter(tradeNeedsSpotEntryBackfill);
  if (targets.length === 0) return;

  const { patches, enrichedCount, fetchCount } = await enrichTradesSpotAtEntry({
    trades: targets,
    coinbase: cb,
    maxFetches: config.aiModel.spotEntryCycleBackfillMaxFetches,
    fetchConcurrency: 1,
  });

  if (patches.length > 0) {
    await updateTradesBatch(patches);
    log.info("Persisted spot-at-entry backfill patches", {
      enrichedCount,
      fetchCount,
      patchCount: patches.length,
    });
  }
}

export type { RiskOverridesByMarket };

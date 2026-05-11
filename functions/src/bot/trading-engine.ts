import { v4 as uuidv4 } from "uuid";
import {
  config,
  applyPaperTradeOverride,
  applyRiskOverrides,
  resetMomentumEntryGuardsToEnvDefaults,
} from "../config";
import { getMarketApi, getPortfolioApi } from "../services/kalshi-client";
import { getMarketLiveOrHistorical } from "../services/kalshi-market-lookup";
import { validateGetMarketResponse } from "../services/kalshi-response-validation";
import {
  fetchOpenMarkets,
  tradeableMarketsForActiveStrategies,
  fetchOrderbooksForMarkets,
  fetchOrderbookWithRetry,
  type MarketCandidate,
} from "./scanner";
import { isEntryHourBlockedNow } from "./entry-hours";
import { computeTradesLowerBoundIso } from "./trading-cycle-trades";
import { stableJson } from "../utils/stable-json";
import { buildScannedMarket } from "./scanned-market";
import { executeTrade } from "./executor";
import { checkExits } from "./exit-monitor";
import { RiskManager } from "./risk";
import { StrategyRegistry } from "./strategies/registry";
import type {
  PersistedState,
  OpenPosition,
  TradeRecord,
  Alert,
  Signal,
  ScannedMarket,
  PriceSnapshot,
  RunTradingCycleOptions,
  SpotSnapshot,
  PolymarketSnapshot,
} from "../types";
import {
  loadState,
  saveState,
  loadPositions,
  loadTrades,
  loadTradesForTradingCycle,
  deletePosition,
  updateTrade,
  updateTradesBatch,
  savePosition,
  saveRisk,
  saveConfig,
  saveSignalsAndScanned,
  addAlerts,
  loadPriceHistoryDoc,
  savePriceHistory,
  loadConfigOverrides,
  loadConfigOverridesByMarket,
  type RiskOverridesByMarket,
} from "../persistence/firestore-persistence";
import { CoinbaseService } from "../services/coinbase-service";
import { PolymarketService } from "../services/polymarket-service";
import { createLogger } from "../utils/logger";
import {
  etDayPrefix,
  sumSettledPnlForEtDay,
  ymdInEastern,
} from "../utils/pnl";
import { formatTickerShort } from "../utils/ticker-display";
import { evaluateLossStreakPause } from "./loss-streak-pause";
import { syncKalshiAppTradesFromApi } from "../services/kalshi-external-trade-sync";

export type { RunTradingCycleOptions };

const log = createLogger("trading-engine");

/** Per warm instance: skip dashboard writes when payload unchanged. */
let lastSavedRiskJson = "";
let lastSavedConfigJson = "";
let lastSavedSignalsJson = "";

function assetPrefixFromTicker(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  return first.replace(/\d+[Mm]$/, "") || first;
}

/** Bot-wide risk limits (cash limits and caps are not read from per-market overrides). */
function riskCfgForTicker(): {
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

function dailyRealizedPnlByPrefix(trades: TradeRecord[]): Map<string, number> {
  const today = etDayPrefix();
  const out = new Map<string, number>();
  for (const t of trades) {
    if (t.status !== "settled" || t.pnl === null || !t.settledAt) continue;
    if (ymdInEastern(t.settledAt) !== today) continue;
    const p = assetPrefixFromTicker(t.ticker);
    out.set(p, (out.get(p) ?? 0) + t.pnl);
  }
  return out;
}

let coinbaseService: CoinbaseService | null = null;

function getCoinbaseService(): CoinbaseService | null {
  if (!config.coinbase.enabled) return null;
  if (!coinbaseService) coinbaseService = new CoinbaseService();
  return coinbaseService;
}

let polymarketService: PolymarketService | null = null;

function getPolymarketService(): PolymarketService | null {
  if (!config.polymarket.enabled) return null;
  if (!polymarketService) polymarketService = new PolymarketService();
  return polymarketService;
}

async function fetchCoinbaseSpotMapForFullCycle(
  cb: CoinbaseService | null,
  candidates: MarketCandidate[],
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
    log.warn("Coinbase spot data fetch failed, continuing without", {
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
}

async function fetchCoinbaseSpotMapForEntryHoursIdle(
  cb: CoinbaseService | null,
  candidates: MarketCandidate[],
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
    log.warn("Coinbase spot data fetch failed (entry-hours idle)", {
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
}

async function fetchPolymarketMapForFullCycle(
  pm: PolymarketService | null,
  candidates: MarketCandidate[],
): Promise<Map<string, PolymarketSnapshot> | undefined> {
  if (!pm) return undefined;
  log.info("Polymarket cross-check (engine): fetching", {
    candidateCount: candidates.length,
  });
  try {
    const m = await pm.buildPolymarketMap(candidates);
    log.info("Polymarket cross-check (engine): ok", { matchCount: m.size });
    return m;
  } catch (err) {
    log.warn("Polymarket cross-check failed, continuing without", {
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
}

async function fetchPolymarketMapForEntryHoursIdle(
  pm: PolymarketService | null,
  candidates: MarketCandidate[],
): Promise<Map<string, PolymarketSnapshot> | undefined> {
  if (!pm) return undefined;
  try {
    return await pm.buildPolymarketMap(candidates);
  } catch (err) {
    log.warn("Polymarket cross-check failed (entry-hours idle)", {
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
}

/** Firestore may still list legacy `momentum` after strategy rename. */
function normalizeEnabledStrategies(ids: string[] | undefined): string[] {
  const base = ids?.length ? ids : ["custom"];
  return base.map((id) => (id === "momentum" ? "custom" : id));
}

function hasPlaceholderMarketTitle(ticker: string, title: string | null | undefined): boolean {
  const text = (title ?? "").trim();
  if (!text) return true;
  if (text === ticker) return true;
  if (/target\s*price\s*:\s*tbd/i.test(text)) return true;
  if (/\babove\s+tbd\b/i.test(text)) return true;
  return false;
}

function marketDisplayTitle(market: {
  ticker: string;
  yes_sub_title?: string | null;
  no_sub_title?: string | null;
  title?: string | null;
}): string {
  const yes = (market.yes_sub_title ?? "").trim();
  const no = (market.no_sub_title ?? "").trim();
  if (yes && no) return `${yes} / ${no}`;
  const generic = (market.title ?? "").trim();
  if (generic) return generic;
  return market.ticker;
}

/**
 * Early fills can carry placeholder labels (`Target Price: TBD` or ticker fallback).
 * Backfill open-trade / open-position titles once Kalshi later exposes concrete strikes.
 */
async function backfillOpenTitlesFromMarketData(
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

  const resolvedTitleByTicker = new Map<string, string>();
  for (const ticker of tickers) {
    try {
      const market = await getMarketLiveOrHistorical(ticker);
      const nextTitle = marketDisplayTitle(market);
      if (!hasPlaceholderMarketTitle(ticker, nextTitle)) {
        resolvedTitleByTicker.set(ticker, nextTitle);
      }
    } catch (err) {
      log.debug("Title backfill skipped (market lookup failed)", {
        ticker,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  if (resolvedTitleByTicker.size === 0) return;

  let updatedTrades = 0;
  for (const trade of openTrades) {
    const nextTitle = resolvedTitleByTicker.get(trade.ticker);
    if (!nextTitle || trade.title === nextTitle) continue;
    await updateTrade(trade.id, { title: nextTitle });
    trade.title = nextTitle;
    updatedTrades++;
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
async function fetchScannedMarketsForDashboardSnapshot(): Promise<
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Parallel Firestore load+save per ticker; cap avoids hammering quotas on wide scans. */
const PRICE_HISTORY_FIRESTORE_CONCURRENCY = 8;

/** Parallel Kalshi market + orderbook fetches for entry-hours idle path (open positions). */
const ENTRY_HOURS_IDLE_TICKER_FETCH_CONCURRENCY = 4;

/** Parallel market lookups for P&L reconcile + null-P&L backfill (distinct tickers). */
const RECONCILE_SETTLEMENT_MARKET_CONCURRENCY = 6;

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const i = nextIndex++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]!);
    }
  }

  const n = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}

async function buildPriceHistoryMap(candidates: MarketCandidate[]): Promise<{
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
async function fetchMarketCandidatesForTickers(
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
async function refreshKalshiBalanceIfLive(riskManager: RiskManager): Promise<void> {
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

/**
 * Refetch Kalshi cash balance and persist `bot/risk` (dashboard gauges).
 * No-op in paper mode. Used after manual Kalshi app sync from the app.
 */
export async function refreshLiveKalshiBalanceInRiskStatus(): Promise<void> {
  if (config.paperTrade) return;
  const state = await loadState();
  const positions = await loadPositions();
  const riskManager = new RiskManager(state, positions);
  await refreshKalshiBalanceIfLive(riskManager);
  await saveRisk(riskManager.getStatus());
}

/**
 * Query Kalshi's settlements API for the real revenue/cost on a settled position.
 * Returns { pnl, revenue, cost } or null if the data isn't available yet.
 */
async function fetchRealSettlementPnl(ticker: string): Promise<{
  pnl: number;
  revenueDollars: number;
  costDollars: number;
} | null> {
  try {
    const res = await getPortfolioApi().getSettlements(
      undefined,
      undefined,
      ticker,
    );
    const settlements = res.data.settlements ?? [];
    const s = settlements.find((x) => x.ticker === ticker);
    if (!s) return null;

    const revRaw = s.revenue;
    if (typeof revRaw !== "number" || !Number.isFinite(revRaw)) {
      log.warn("Kalshi settlement missing revenue — ignoring", { ticker });
      return null;
    }
    const revenueDollars = revRaw / 100;
    const y = parseFloat(String(s.yes_total_cost_dollars ?? ""));
    const n = parseFloat(String(s.no_total_cost_dollars ?? ""));
    if (!Number.isFinite(y) || !Number.isFinite(n)) {
      log.warn("Kalshi settlement missing cost fields — ignoring", {
        ticker,
        yes_total_cost_dollars: s.yes_total_cost_dollars,
        no_total_cost_dollars: s.no_total_cost_dollars,
      });
      return null;
    }
    const costDollars = y + n;
    const pnl = Math.round((revenueDollars - costDollars) * 100) / 100;
    if (!Number.isFinite(pnl)) {
      return null;
    }
    return { pnl, revenueDollars, costDollars };
  } catch (err) {
    log.warn("Failed to fetch real settlement from Kalshi", {
      ticker,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function computePositionSettlementPnl(
  pos: OpenPosition,
  result: "yes" | "no",
): number {
  return (
    Math.round(
      ((result === "yes" ? pos.yesContracts : pos.noContracts) -
        pos.totalCost) *
        100,
    ) / 100
  );
}

function computeTradeSettlementPnl(
  trade: TradeRecord,
  result: "yes" | "no",
): number {
  const payout = result === "yes" ? trade.yesContracts : trade.noContracts;
  return Math.round((payout - trade.totalCost) * 100) / 100;
}

async function checkSettlements(
  riskManager: RiskManager,
  trades: TradeRecord[],
): Promise<{ alerts: Alert[] }> {
  const positions = riskManager.getPositions();
  const alerts: Alert[] = [];

  for (const pos of positions) {
    try {
      const market = await getMarketLiveOrHistorical(pos.ticker);

      const isSettled =
        market.status === "finalized" ||
        market.status === "determined" ||
        (market.result !== undefined && market.result !== "");

      if (!isSettled) continue;

      const result = market.result;
      if (result !== "yes" && result !== "no") continue;

      const computedPnl = computePositionSettlementPnl(pos, result);

      let pnl = computedPnl;
      let pnlSource = "computed";

      if (!config.paperTrade) {
        const real = await fetchRealSettlementPnl(pos.ticker);
        if (real) {
          pnl = real.pnl;
          pnlSource = "kalshi";
          if (Math.abs(real.pnl - computedPnl) > 0.01) {
            log.warn("Settlement P&L mismatch — using Kalshi value", {
              ticker: pos.ticker,
              kalshiPnl: real.pnl.toFixed(2),
              computedPnl: computedPnl.toFixed(2),
              kalshiRevenue: real.revenueDollars.toFixed(2),
              kalshiCost: real.costDollars.toFixed(2),
              storedCost: pos.totalCost.toFixed(2),
            });
          }
        } else {
          log.warn(
            "Kalshi settlement data not available — falling back to computed P&L",
            {
              ticker: pos.ticker,
              computedPnl: computedPnl.toFixed(2),
            },
          );
        }
      }

      log.info("Position settled", {
        ticker: pos.ticker,
        result,
        pnl: pnl.toFixed(2),
        pnlSource,
      });

      const openTrades = trades.filter(
        (t) =>
          t.ticker === pos.ticker &&
          (t.status === "open" ||
            t.status === "partial" ||
            t.status === "pending"),
      );
      if (openTrades.length === 0) {
        log.error(
          "Settlement: Kalshi shows result but no open trades for ticker — skip delete to avoid orphan trades",
          { ticker: pos.ticker },
        );
        continue;
      }
      const totalTradesCost = openTrades.reduce(
        (sum, t) => sum + t.totalCost,
        0,
      );

      const settledAt = new Date().toISOString();
      for (const trade of openTrades) {
        let tradePnl: number;
        if (openTrades.length === 1) {
          tradePnl = pnl;
        } else {
          const costShare =
            totalTradesCost > 0
              ? trade.totalCost / totalTradesCost
              : 1 / openTrades.length;
          tradePnl = Math.round(pnl * costShare * 100) / 100;
        }
        await updateTrade(trade.id, {
          status: "settled",
          pnl: tradePnl,
          settledAt,
        });
        trade.status = "settled";
        trade.pnl = tradePnl;
        trade.settledAt = settledAt;
      }

      await deletePosition(pos.ticker);
      await riskManager.recordSettlement(pnl, pos.totalCost, trades);
      riskManager.removePosition(pos.ticker);

      alerts.push({
        id: uuidv4(),
        severity: pnl >= 0 ? "success" : "warning",
        message: `Position settled: ${formatTickerShort(pos.ticker)} → ${result.toUpperCase()} | P&L: $${pnl.toFixed(2)}`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      log.warn("Failed to check settlement", {
        ticker: pos.ticker,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const positionTickers = new Set(positions.map((p) => p.ticker));
  const externalOnlyByTicker = new Map<string, TradeRecord[]>();
  for (const t of trades) {
    if (t.status !== "open" || t.external !== true) continue;
    if (positionTickers.has(t.ticker)) continue;
    const arr = externalOnlyByTicker.get(t.ticker) ?? [];
    arr.push(t);
    externalOnlyByTicker.set(t.ticker, arr);
  }

  for (const [ticker, openList] of externalOnlyByTicker) {
    try {
      const market = await getMarketLiveOrHistorical(ticker);
      const isSettled =
        market.status === "finalized" ||
        market.status === "determined" ||
        (market.result !== undefined && market.result !== "");
      if (!isSettled) continue;
      const result = market.result;
      if (result !== "yes" && result !== "no") continue;

      let totalTickerPnl = 0;
      const settledAt = new Date().toISOString();
      for (const trade of openList) {
        const tradePnl = computeTradeSettlementPnl(trade, result);
        totalTickerPnl += tradePnl;
        await updateTrade(trade.id, {
          status: "settled",
          pnl: tradePnl,
          settledAt,
        });
        trade.status = "settled";
        trade.pnl = tradePnl;
        trade.settledAt = settledAt;
      }

      await riskManager.recordSettlement(0, undefined, trades);

      alerts.push({
        id: uuidv4(),
        severity: totalTickerPnl >= 0 ? "success" : "warning",
        message: `External trade(s) settled: ${formatTickerShort(ticker)} → ${result.toUpperCase()} | P&L: $${totalTickerPnl.toFixed(2)}`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      log.warn("Failed to settle external Kalshi-app trades", {
        ticker,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const nullPnlTrades = trades.filter(
    (t) => t.status === "settled" && t.pnl === null,
  );
  if (nullPnlTrades.length > 0) {
    const byTickerNullPnl = new Map<string, TradeRecord[]>();
    for (const t of nullPnlTrades) {
      const arr = byTickerNullPnl.get(t.ticker) ?? [];
      arr.push(t);
      byTickerNullPnl.set(t.ticker, arr);
    }
    await mapWithConcurrency(
      Array.from(byTickerNullPnl.entries()),
      RECONCILE_SETTLEMENT_MARKET_CONCURRENCY,
      async ([ticker, list]) => {
        try {
          const market = await getMarketLiveOrHistorical(ticker);
          const result = market.result;
          if (result !== "yes" && result !== "no") return;
          const rows: Array<{ trade: TradeRecord; pnl: number }> = [];
          for (const trade of list) {
            rows.push({
              trade,
              pnl: computeTradeSettlementPnl(trade, result),
            });
          }
          if (rows.length === 0) return;
          await updateTradesBatch(
            rows.map(({ trade, pnl }) => ({
              id: trade.id,
              patch: { pnl },
            })),
          );
          for (const { trade, pnl } of rows) {
            trade.pnl = pnl;
            log.info("Backfilled P&L for settled trade", {
              tradeId: trade.id,
              ticker: trade.ticker,
              result,
              pnl: pnl.toFixed(2),
            });
          }
        } catch (err) {
          log.warn("Failed to backfill P&L", {
            ticker,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    );
  }

  return { alerts };
}

/**
 * Reconcile P&L for all settled trades against market result + stored trade cost.
 * Updates Firestore trade docs where the stored P&L differs from expected payout-minus-cost.
 */
export async function reconcileSettlementPnl(): Promise<{
  checked: number;
  updated: number;
  skipped: number;
  details: {
    tradeId: string;
    ticker: string;
    oldPnl: number;
    newPnl: number;
  }[];
}> {
  const trades = await loadTrades();
  const settled = trades.filter((t) => t.status === "settled");

  const tickerGroups = new Map<string, typeof settled>();
  for (const t of settled) {
    const group = tickerGroups.get(t.ticker) ?? [];
    group.push(t);
    tickerGroups.set(t.ticker, group);
  }

  type ReconcileChunk = {
    checked: number;
    skipped: number;
    updated: number;
    details: {
      tradeId: string;
      ticker: string;
      oldPnl: number;
      newPnl: number;
    }[];
  };

  const chunks = await mapWithConcurrency(
    Array.from(tickerGroups.entries()),
    RECONCILE_SETTLEMENT_MARKET_CONCURRENCY,
    async ([ticker, tickerTrades]): Promise<ReconcileChunk> => {
      const checked = tickerTrades.length;
      try {
        const market = await getMarketLiveOrHistorical(ticker);
        const result = market.result ?? null;
        if (result !== "yes" && result !== "no") {
          log.debug("Reconcile: market result unavailable", { ticker, result });
          return { checked, skipped: tickerTrades.length, updated: 0, details: [] };
        }
        const batch: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
        const details: ReconcileChunk["details"] = [];
        for (const trade of tickerTrades) {
          const newPnl = computeTradeSettlementPnl(trade, result);
          const oldPnl = trade.pnl ?? 0;
          if (Math.abs(newPnl - oldPnl) < 0.005) continue;
          batch.push({ id: trade.id, patch: { pnl: newPnl } });
          details.push({ tradeId: trade.id, ticker, oldPnl, newPnl });
          log.info("Reconcile: updated trade P&L", {
            tradeId: trade.id,
            ticker,
            oldPnl: oldPnl.toFixed(2),
            newPnl: newPnl.toFixed(2),
          });
        }
        if (batch.length > 0) {
          await updateTradesBatch(batch);
        }
        return {
          checked,
          skipped: 0,
          updated: batch.length,
          details,
        };
      } catch (err) {
        log.debug("Reconcile: failed to load market result", {
          ticker,
          error: err instanceof Error ? err.message : String(err),
        });
        return { checked, skipped: tickerTrades.length, updated: 0, details: [] };
      }
    },
  );

  let checked = 0;
  let updated = 0;
  let skipped = 0;
  const details: ReconcileChunk["details"] = [];
  for (const c of chunks) {
    checked += c.checked;
    skipped += c.skipped;
    updated += c.updated;
    details.push(...c.details);
  }

  log.info("Reconciliation complete", {
    checked,
    updated,
    skipped,
    tickers: tickerGroups.size,
  });

  const state = await loadState();
  const tradesAfter = await loadTrades();
  state.dailyNetRealizedPnl = sumSettledPnlForEtDay(tradesAfter);
  await saveState(state);
  const openPositions = await loadPositions();
  await saveRisk(new RiskManager(state, openPositions).getStatus());

  return { checked, updated, skipped, details };
}

function syncDailyNetRealizedPnlFromTrades(
  state: PersistedState,
  trades: TradeRecord[],
): void {
  state.dailyNetRealizedPnl = sumSettledPnlForEtDay(trades);
}

/** Clears loss-streak pause after configured delay (same entry-hour guard as manual resume). */
async function maybeAutoResumeFromLossStreak(
  state: PersistedState,
  dryRun: boolean,
): Promise<void> {
  if (dryRun) return;
  const hours = config.risk.lossStreakAutoResumeAfterHours;
  if (hours <= 0) return;
  if (!state.paused || state.pausedByEntryHours) return;
  const at = state.lossStreakPausedAtMs;
  if (at == null || at <= 0) return;
  if (Date.now() - at < hours * 3_600_000) return;
  const { blocked, hourEt } = isEntryHourBlockedNow(Date.now());
  if (blocked) {
    log.info("Loss-streak auto-resume skipped (restricted entry hour)", {
      hourEt,
    });
    return;
  }
  state.paused = false;
  state.pausedByEntryHours = false;
  state.lossStreakPausedAtMs = null;
  state.lossStreakResumeAfterMs = Date.now();
  await saveState(state);
  await addAlerts([
    {
      id: uuidv4(),
      severity: "info",
      message: `Loss-streak auto-resume: ${hours}h elapsed since loss-streak pause`,
      timestamp: new Date().toISOString(),
    },
  ]);
  log.info("Loss-streak auto-resume", { hours, pausedAtMs: at });
}

async function maybePauseForLossStreak(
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
  await riskManager.setPaused(true);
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

export async function runTradingCycle(
  options?: RunTradingCycleOptions,
): Promise<void> {
  const dryRun = options?.dryRun === true;
  const state: PersistedState = await loadState();

  applyPaperTradeOverride(state.paperTradeOverride);

  const [riskOverrides, riskOverridesByMarket] = await Promise.all([
    loadConfigOverrides(),
    loadConfigOverridesByMarket(),
  ]);

  applyRiskOverrides(riskOverrides);
  resetMomentumEntryGuardsToEnvDefaults();

  await maybeAutoResumeFromLossStreak(state, dryRun);

  const runKalshiSync =
    config.syncKalshiAppTrades &&
    !config.paperTrade &&
    options?.runKalshiAppTradeSync !== false;
  const minKalshiMs = config.syncKalshiAppTradesMinIntervalMs;
  const nowMs = Date.now();
  const lastKalshi = state.lastKalshiAppSyncAtMs;
  const tooSoon =
    minKalshiMs > 0 &&
    typeof lastKalshi === "number" &&
    nowMs - lastKalshi < minKalshiMs;

  if (runKalshiSync && !tooSoon) {
    try {
      const syncResult = await syncKalshiAppTradesFromApi();
      state.lastKalshiAppSyncAtMs = nowMs;
      await saveState(state);
      if (syncResult.imported > 0 || syncResult.errors > 0) {
        log.info("Kalshi app trade sync", { ...syncResult });
      }
    } catch (err) {
      log.warn("Kalshi app trade sync failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const tradesSinceIso = computeTradesLowerBoundIso(
    Date.now(),
    config.risk.lossStreakWindowMinutes * 60_000,
    config.momentum.lossCooldownMs,
  );

  const entrySchedule = isEntryHourBlockedNow(Date.now());
  let entryHoursScheduleDirty = false;
  if (!entrySchedule.blocked) {
    if (state.entryHoursHeavyIdleLastEtHour != null) {
      state.entryHoursHeavyIdleLastEtHour = null;
      entryHoursScheduleDirty = true;
    }
    if (state.pausedByEntryHours) {
      state.paused = false;
      state.pausedByEntryHours = false;
      entryHoursScheduleDirty = true;
    }
  } else if (!state.paused) {
    state.paused = true;
    state.pausedByEntryHours = true;
    entryHoursScheduleDirty = true;
    log.info("Auto-paused for restricted entry hours", {
      hourEt: entrySchedule.hourEt,
    });
  }
  if (entryHoursScheduleDirty) {
    await saveState(state);
  }

  const positions = await loadPositions();
  const riskManager = new RiskManager(state, positions);

  if (riskManager.isPaused() && !state.pausedByEntryHours && !dryRun) {
    log.info("Bot is paused (manual), skipping cycle");
    const trades = await loadTradesForTradingCycle(tradesSinceIso);
    await backfillOpenTitlesFromMarketData(riskManager, trades, dryRun);
    syncDailyNetRealizedPnlFromTrades(state, trades);
    await saveState(state);
    await writeStatusDocs(state, riskManager, [], [], riskOverridesByMarket);
    return;
  }

  const entryBlock = isEntryHourBlockedNow(Date.now());
  if (entryBlock.blocked && entryBlock.hourEt !== null) {
    const alreadyRanHeavyThisEtHour =
      state.entryHoursHeavyIdleLastEtHour === entryBlock.hourEt;
    if (alreadyRanHeavyThisEtHour) {
      log.info(
        "Restricted entry hours — exits already ran this ET hour; minimal tick",
        { hourEt: entryBlock.hourEt },
      );
      const trades = await loadTradesForTradingCycle(tradesSinceIso);
      await backfillOpenTitlesFromMarketData(riskManager, trades, dryRun);
      syncDailyNetRealizedPnlFromTrades(state, trades);

      const idleAlerts: Alert[] = [];
      if (!dryRun) {
        const needsSettlementPoll =
          riskManager.getPositions().length > 0 ||
          trades.some(
            (t) =>
              t.status === "open" ||
              t.status === "partial" ||
              t.status === "pending",
          );
        if (needsSettlementPoll) {
          const settlementResult = await checkSettlements(riskManager, trades);
          idleAlerts.push(...settlementResult.alerts);
          await maybePauseForLossStreak(state, riskManager, trades);
          syncDailyNetRealizedPnlFromTrades(state, trades);
        }
      }

      state.scanCount = (state.scanCount ?? 0) + 1;
      state.lastScanAt = new Date().toISOString();
      await saveState(state);
      const dashboardScannedMinimal =
        await fetchScannedMarketsForDashboardSnapshot();
      await writeStatusDocs(
        state,
        riskManager,
        [],
        dashboardScannedMinimal,
        riskOverridesByMarket,
      );
      if (idleAlerts.length > 0) {
        await addAlerts(idleAlerts);
      }
      return;
    }

    log.info(
      "Restricted entry hours — skipping broad market scan; running exits/settlements (once this ET hour)",
      { hourEt: entryBlock.hourEt },
    );
    let trades = await loadTradesForTradingCycle(tradesSinceIso);
    await backfillOpenTitlesFromMarketData(riskManager, trades, dryRun);
    riskManager.setDailyRealizedPnlByPrefix(dailyRealizedPnlByPrefix(trades));
    syncDailyNetRealizedPnlFromTrades(state, trades);

    const tickers = [
      ...new Set(riskManager.getPositions().map((p) => p.ticker)),
    ];
    const positionCandidates = await fetchMarketCandidatesForTickers(tickers);

    let priceHistoryMap = new Map<string, PriceSnapshot[]>();
    let peakRoiByTicker = new Map<string, number | null>();
    if (positionCandidates.length > 0) {
      const ph = await buildPriceHistoryMap(positionCandidates);
      priceHistoryMap = ph.priceHistoryMap;
      peakRoiByTicker = ph.peakRoiByTicker;
    }

    let spotDataMap: Map<string, SpotSnapshot> | undefined;
    let polymarketMap: Map<string, PolymarketSnapshot> | undefined;
    if (positionCandidates.length > 0) {
      const cbIdle = getCoinbaseService();
      const pmIdle = getPolymarketService();
      [spotDataMap, polymarketMap] = await Promise.all([
        fetchCoinbaseSpotMapForEntryHoursIdle(cbIdle, positionCandidates),
        fetchPolymarketMapForEntryHoursIdle(pmIdle, positionCandidates),
      ]);
    }

    const idleAlerts: Alert[] = [];

    if (
      !dryRun &&
      config.exit.enabled &&
      (!state.paused || state.pausedByEntryHours)
    ) {
      const exitResult = await checkExits(
        riskManager,
        priceHistoryMap,
        trades,
        spotDataMap,
        riskOverridesByMarket,
        peakRoiByTicker,
      );
      idleAlerts.push(...exitResult.alerts);
      trades = exitResult.updatedTrades;
    }

    if (!dryRun) {
      const settlementResult = await checkSettlements(riskManager, trades);
      idleAlerts.push(...settlementResult.alerts);
      await maybePauseForLossStreak(state, riskManager, trades);
    }

    state.scanCount = (state.scanCount ?? 0) + 1;
    state.lastScanAt = new Date().toISOString();
    state.enabledStrategies = new StrategyRegistry(
      normalizeEnabledStrategies(state.enabledStrategies),
    ).getEnabledIds();

    syncDailyNetRealizedPnlFromTrades(state, trades);
    state.entryHoursHeavyIdleLastEtHour = entryBlock.hourEt;
    await Promise.all([
      saveState(state),
      refreshKalshiBalanceIfLive(riskManager),
    ]);

    const dashboardScannedIdle =
      await fetchScannedMarketsForDashboardSnapshot();
    await writeStatusDocs(
      state,
      riskManager,
      [],
      dashboardScannedIdle,
      riskOverridesByMarket,
    );

    if (idleAlerts.length > 0) {
      await addAlerts(idleAlerts);
    }

    log.info(
      dryRun
        ? "Trading cycle complete (restricted entry hours idle, dry run)"
        : "Trading cycle complete (restricted entry hours idle)",
      {
        scanCount: state.scanCount,
        positionTickers: tickers.length,
        alerts: idleAlerts.length,
        hourEt: entryBlock.hourEt,
      },
    );
    return;
  }

  const strategyRegistry = new StrategyRegistry(
    normalizeEnabledStrategies(state.enabledStrategies),
  );

  let allMarkets;
  try {
    allMarkets = await fetchOpenMarkets();
  } catch (err) {
    log.error("Failed to fetch open markets", {
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  const filtered = tradeableMarketsForActiveStrategies(allMarkets);
  const candidates = await fetchOrderbooksForMarkets(filtered);

  if (allMarkets.length > filtered.length) {
    log.warn("[BUY-PRECHECK-REASON] markets filtered before strategy", {
      openMarkets: allMarkets.length,
      tradeableAfterFilters: filtered.length,
      dropped: allMarkets.length - filtered.length,
    });
  }

  if (filtered.length > candidates.length) {
    log.warn("[BUY-PRECHECK-REASON] missing orderbooks before strategy", {
      tradeableAfterFilters: filtered.length,
      withOrderbooks: candidates.length,
      dropped: filtered.length - candidates.length,
    });
  }

  if (candidates.length === 0) {
    log.info("No candidates with orderbooks");
    const trades = await loadTradesForTradingCycle(tradesSinceIso);
    await backfillOpenTitlesFromMarketData(riskManager, trades, dryRun);
    syncDailyNetRealizedPnlFromTrades(state, trades);
    await Promise.all([
      saveState(state),
      writeStatusDocs(state, riskManager, [], [], riskOverridesByMarket),
    ]);
    return;
  }

  const { priceHistoryMap, peakRoiByTicker } =
    await buildPriceHistoryMap(candidates);

  const scannedMarkets: ScannedMarket[] = [];
  const currentPositions = riskManager.getPositions();

  for (const candidate of candidates) {
    scannedMarkets.push(buildScannedMarket(candidate));
  }

  const cb = getCoinbaseService();
  const pm = getPolymarketService();

  const [spotDataMap, polymarketMap, tradesLoaded] = await Promise.all([
    fetchCoinbaseSpotMapForFullCycle(cb, candidates),
    fetchPolymarketMapForFullCycle(pm, candidates),
    loadTradesForTradingCycle(tradesSinceIso),
  ]);

  let trades = tradesLoaded;
  await backfillOpenTitlesFromMarketData(riskManager, trades, dryRun);

  riskManager.setDailyRealizedPnlByPrefix(dailyRealizedPnlByPrefix(trades));

  syncDailyNetRealizedPnlFromTrades(state, trades);

  const signals: Signal[] = strategyRegistry.evaluate(
    candidates,
    currentPositions,
    priceHistoryMap,
    trades,
    spotDataMap,
    polymarketMap,
    riskOverridesByMarket,
    state.scanCount ?? 0,
  );

  const allAlerts: Alert[] = [];

  if (!dryRun) {
    for (const signal of signals) {
      if (riskManager.isPaused()) break;
      const result = await executeTrade(
        signal,
        riskManager,
        state.scanCount ?? 0,
        riskCfgForTicker(),
      );
      allAlerts.push(...result.alerts);
      if (result.trade) {
        trades.unshift(result.trade);
      }
      if (result.shouldPause) {
        await riskManager.setPaused(true);
        break;
      }
    }

    if (config.exit.enabled && !riskManager.isPaused()) {
      const exitResult = await checkExits(
        riskManager,
        priceHistoryMap,
        trades,
        spotDataMap,
        riskOverridesByMarket,
        peakRoiByTicker,
      );
      allAlerts.push(...exitResult.alerts);
    }

    const settlementResult = await checkSettlements(riskManager, trades);

    allAlerts.push(...settlementResult.alerts);

    await maybePauseForLossStreak(state, riskManager, trades);
  }

  state.scanCount = (state.scanCount ?? 0) + 1;
  state.lastScanAt = new Date().toISOString();
  state.enabledStrategies = strategyRegistry.getEnabledIds();

  syncDailyNetRealizedPnlFromTrades(state, trades);
  await Promise.all([
    saveState(state),
    refreshKalshiBalanceIfLive(riskManager),
  ]);

  await writeStatusDocs(
    state,
    riskManager,
    signals,
    scannedMarkets,
    riskOverridesByMarket,
  );

  if (allAlerts.length > 0) {
    await addAlerts(allAlerts);
  }

  log.info(
    dryRun ? "Trading cycle complete (dry run)" : "Trading cycle complete",
    {
      scanCount: state.scanCount,
      candidates: candidates.length,
      signals: signals.length,
      alerts: allAlerts.length,
    },
  );
}

async function writeStatusDocs(
  state: PersistedState,
  riskManager: RiskManager,
  signals: Signal[],
  scannedMarkets: ScannedMarket[],
  riskOverridesByMarket: RiskOverridesByMarket,
): Promise<void> {
  const riskPayload = riskManager.getStatus();
  const riskJson = stableJson(riskPayload);
  if (riskJson !== lastSavedRiskJson) {
    await saveRisk(riskPayload);
    lastSavedRiskJson = riskJson;
  }

  const runtimeConfig = {
    scanIntervalMs: config.scanIntervalMs,
    minEdgePct: config.momentum.minEdgePct,
    minVolume: config.signal.minVolume,
    shortTermMaxCloseHours: config.signal.shortTermMaxCloseHours,
    shortTermMinCloseMinutes: config.signal.shortTermMinCloseMinutes,
    minMinutesAfterOpen: config.signal.minMinutesAfterOpen,
    coinFlipMaxMidDeviation: config.signal.coinFlipMaxMidDeviation,
    minMinutesBeforeClose: config.signal.minMinutesBeforeClose,
    maxMinutesToClose: config.signal.maxMinutesToClose,
    disabledEntryHoursEt: [...config.signal.disabledEntryHoursEt],
    entryHoursStrictModeEnabled: config.signal.entryHoursStrictModeEnabled,
    entryHoursStrictMinStrikeDistancePct:
      config.signal.entryHoursStrictMinStrikeDistancePct,
    maxPositionSize: config.risk.maxPositionSize,
    maxOpenPositions: config.risk.maxOpenPositions,
    dailyLossLimit: config.risk.dailyLossLimit,
    totalCapitalLimit: config.risk.totalCapitalLimit,
    lossStreakPauseEnabled: config.risk.lossStreakPauseEnabled,
    lossStreakMinLosses: config.risk.lossStreakMinLosses,
    lossStreakWindowMinutes: config.risk.lossStreakWindowMinutes,
    lossStreakMaxLossAmount: config.risk.lossStreakMaxLossAmount,
    lossStreakAutoResumeAfterHours: config.risk.lossStreakAutoResumeAfterHours,
    paperTrade: config.paperTrade,
    minStrikeDistancePct: config.momentum.minStrikeDistancePct,
    autoStrikeDistance: config.momentum.autoStrikeDistance,
    autoStrikeDistanceAtrMultiple:
      config.momentum.autoStrikeDistanceAtrMultiple,
    positionSizingMode: config.momentum.positionSizingMode,
    positionSizingTrendWeight: config.momentum.positionSizingTrendWeight,
    positionSizingSpreadRef: config.momentum.positionSizingSpreadRef,
    maxSpread: config.momentum.maxSpread,
    maxDirectionalSpread: config.momentum.maxDirectionalSpread,
    minDisplacement: config.momentum.minDisplacement,
    minTrendStrength: config.momentum.minTrendStrength,
    volumeMinTrendForEntry: config.momentum.volumeMinTrendForEntry,
    minEntryImpliedAsk: config.momentum.minEntryImpliedAsk,
    maxEntryImpliedAsk: config.momentum.maxEntryImpliedAsk,
    cheapEntryMaxImpliedAsk: config.momentum.cheapEntryMaxImpliedAsk,
    cheapEntryMinEdgeMultiplier: config.momentum.cheapEntryMinEdgeMultiplier,
    cheapEntryMinTrendStrengthMultiplier:
      config.momentum.cheapEntryMinTrendStrengthMultiplier,
    topUpEnabled: config.momentum.topUpEnabled,
    topUpMinSpotVsStrikePct: config.momentum.topUpMinSpotVsStrikePct,
    topUpCooldownSec: Math.max(
      0,
      Math.round(config.momentum.topUpCooldownMs / 1000),
    ),
    topUpMinCyclesSinceOpen: config.momentum.topUpMinCyclesSinceOpen,
    topUpMinMinutesSinceFirstOpen: Math.max(
      0,
      Math.round(config.momentum.topUpMinMsSinceFirstOpen / 60_000),
    ),
    topUpMaxCount: config.momentum.topUpMaxCount,
    topUpEdgeMultiplier: config.momentum.topUpEdgeMultiplier,
    topUpTrendMultiplier: config.momentum.topUpTrendMultiplier,
    topUpMaxMinutesToClose: config.momentum.topUpMaxMinutesToClose,
    earlyTakeProfitEnabled: config.exit.earlyTakeProfitEnabled,
    earlyTakeProfitPrice: config.exit.earlyTakeProfitPrice,
    earlyTakeProfitMinMinutesLeft: config.exit.earlyTakeProfitMinMinutesLeft,
    earlyTakeProfitMaxSpotDistancePct:
      config.exit.earlyTakeProfitMaxSpotDistancePct,
    earlyCutLossEnabled: config.exit.earlyCutLossEnabled,
    earlyCutLossPrice: config.exit.earlyCutLossPrice,
    earlyCutLossMinMinutesLeft: config.exit.earlyCutLossMinMinutesLeft,
    exitMonitorEnabled: config.exit.enabled,
    stopLossPct: config.exit.stopLossPct,
    stopLossSpotProximityPct: config.exit.stopLossSpotProximityPct,
    cryptoEventPrefixes: [...config.markets.cryptoEventPrefixes],
    highEdgeDeferEnabled: config.momentum.highEdgeDeferEnabled,
    highEdgeDeferMinEdgePct: config.momentum.highEdgeDeferMinEdgePct,
    highEdgeDeferMaxMarketAgeMinutes:
      config.momentum.highEdgeDeferMaxMarketAgeMinutes,
    highEdgeDeferMinSpread: config.momentum.highEdgeDeferMinSpread,
    highEdgeDeferThinHistoryExtraSnapshots:
      config.momentum.highEdgeDeferThinHistoryExtraSnapshots,
    aiModelEnabled: config.aiModel.enabled,
    aiModelConfidenceThreshold: config.aiModel.confidenceThreshold,
    aiModelConfidenceLowerBound: config.aiModel.confidenceLowerBound,
    aiModelConfidenceUpperBound: config.aiModel.confidenceUpperBound,
    aiDecisionMultiplier: config.aiModel.aiDecisionMultiplier,
    perMarketOverrides: riskOverridesByMarket,
  };
  const configJson = stableJson(runtimeConfig);
  if (configJson !== lastSavedConfigJson) {
    await saveConfig(runtimeConfig);
    lastSavedConfigJson = configJson;
  }

  const signalsPayload = { signals, scannedMarkets };
  const signalsJson = stableJson(signalsPayload);
  if (signalsJson !== lastSavedSignalsJson) {
    await saveSignalsAndScanned(signals, scannedMarkets);
    lastSavedSignalsJson = signalsJson;
  }
}

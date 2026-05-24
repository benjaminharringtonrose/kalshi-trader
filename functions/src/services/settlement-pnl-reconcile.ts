import type { Market } from "kalshi-typescript";
import type { TradeRecord } from "../types";
import {
  loadState,
  loadTrades,
  loadPositions,
  saveState,
  saveRisk,
  updateTradesBatch,
} from "../persistence/firestore-persistence";
import { RiskManager } from "../bot/risk";
import { sumSettledPnlForEtDay } from "../utils/pnl";
import { createLogger } from "../utils/logger";
import {
  allocateSettlementPnlAcrossTrades,
  fetchAllSettlementPnlByTicker,
  isEarlyExitSettledTrade,
  minSettlementTsFromTrades,
  type RealSettlementPnl,
} from "./kalshi-settlement-pnl";

const log = createLogger("settlement-pnl-reconcile");

/** Serial market lookups for computed P&L fallback (throttled in market-lookup). */
const RECONCILE_SETTLEMENT_MARKET_CONCURRENCY = 1;

const PNL_EPSILON = 0.005;

/** Kalshi portfolio import rows — ticker-level settlement must not apply to these. */
export function isExternalImportTrade(trade: TradeRecord): boolean {
  return trade.external === true;
}

/**
 * Bot trades eligible for Kalshi ticker-level settlement allocation.
 * Excludes early exits and external imports (those use per-row contract math).
 */
export function tradesEligibleForKalshiTickerSettlement(
  tickerTrades: TradeRecord[],
): TradeRecord[] {
  return tickerTrades.filter(
    (t) => !isEarlyExitSettledTrade(t) && !isExternalImportTrade(t),
  );
}

/** Only allocate API settlement when Firestore costs match Kalshi's settlement cost. */
export function firestoreCostMatchesKalshiSettlement(
  trades: TradeRecord[],
  settlement: RealSettlementPnl,
): boolean {
  if (trades.length === 0) return false;
  const firestoreCost = trades.reduce((sum, t) => sum + t.totalCost, 0);
  const drift = Math.abs(firestoreCost - settlement.costDollars);
  const tolerance = Math.max(0.25, settlement.costDollars * 0.02);
  return drift <= tolerance;
}

/** External row with impossible P&L (e.g. whole-ticker settlement applied to one import). */
export function tradeNeedsComputedMarketFallback(trade: TradeRecord): boolean {
  if (isEarlyExitSettledTrade(trade)) return false;
  if (isExternalImportTrade(trade)) {
    if (trade.pnl == null) return true;
    const maxWin =
      Math.round(
        (trade.yesContracts + trade.noContracts - trade.totalCost) * 100,
      ) / 100;
    const maxLoss = Math.round(-trade.totalCost * 100) / 100;
    const pnl = trade.pnl;
    return pnl > maxWin + 0.05 || pnl < maxLoss - 0.05;
  }
  return trade.pnl == null;
}

function buildComputedFallbackPnl(
  tickerTrades: TradeRecord[],
  result: "yes" | "no",
): Map<string, number> {
  const fallbackPnl = new Map<string, number>();
  for (const trade of tickerTrades) {
    if (!tradeNeedsComputedMarketFallback(trade)) continue;
    const computed = computeTradeSettlementPnl(trade, result);
    if (trade.pnl == null || Math.abs(trade.pnl - computed) > PNL_EPSILON) {
      fallbackPnl.set(trade.id, computed);
    }
  }
  return fallbackPnl;
}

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

export function computeTradeSettlementPnl(
  trade: TradeRecord,
  result: "yes" | "no",
): number {
  const payout = result === "yes" ? trade.yesContracts : trade.noContracts;
  return Math.round((payout - trade.totalCost) * 100) / 100;
}

export type SettlementReconcileResult = {
  checked: number;
  updated: number;
  skipped: number;
  details: {
    tradeId: string;
    ticker: string;
    oldPnl: number;
    newPnl: number;
    source: "kalshi" | "computed";
  }[];
};

export type ReconcileSettlementPnlOptions = {
  /** Preloaded ticker → Kalshi settlement P&L (skips bulk API fetch). */
  settlementByTicker?: Map<string, RealSettlementPnl>;
  /** Injectable per-ticker lookup (tests); overrides preloaded map when set. */
  fetchRealSettlement?: (ticker: string) => Promise<RealSettlementPnl | null>;
  /** Delay between paginated settlements pages (bulk load). */
  settlementsPageDelayMs?: number;
};

function applyPnlUpdates(
  ticker: string,
  trades: TradeRecord[],
  newPnlByTradeId: Map<string, number>,
  source: "kalshi" | "computed",
): {
  batch: Array<{ id: string; patch: Partial<TradeRecord> }>;
  details: SettlementReconcileResult["details"];
} {
  const batch: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
  const details: SettlementReconcileResult["details"] = [];
  for (const trade of trades) {
    const newPnl = newPnlByTradeId.get(trade.id);
    if (newPnl === undefined) continue;
    const oldPnl = trade.pnl ?? 0;
    if (Math.abs(newPnl - oldPnl) < PNL_EPSILON) continue;
    batch.push({ id: trade.id, patch: { pnl: newPnl } });
    details.push({ tradeId: trade.id, ticker, oldPnl, newPnl, source });
    log.info("Reconcile: updated trade P&L", {
      tradeId: trade.id,
      ticker,
      oldPnl: oldPnl.toFixed(2),
      newPnl: newPnl.toFixed(2),
      source,
    });
  }
  return { batch, details };
}

/**
 * For settled bot trades, prefer Kalshi settlements API P&L when Firestore costs
 * match the settlement row (per ticker, cost-allocated). External imports and
 * early exits use per-trade contract math only. Falls back to computed P&L for
 * null (and repairs external rows corrupted by ticker-level allocation).
 */
export async function reconcileSettlementPnlAgainstMarkets(
  trades: TradeRecord[],
  fetchMarket: (ticker: string) => Promise<Market>,
  options?: ReconcileSettlementPnlOptions,
): Promise<SettlementReconcileResult> {
  const settled = trades.filter((t) => t.status === "settled");

  log.info("Settlement P&L reconcile: loading Kalshi settlements");
  const settlementByTicker =
    options?.settlementByTicker ??
    (await fetchAllSettlementPnlByTicker({
      minTs: minSettlementTsFromTrades(settled),
      pageDelayMs: options?.settlementsPageDelayMs,
    }));
  log.info("Settlement P&L reconcile: settlements loaded", {
    tickers: settlementByTicker.size,
  });

  const fetchReal =
    options?.fetchRealSettlement ??
    ((ticker: string) =>
      Promise.resolve(settlementByTicker.get(ticker) ?? null));

  const tickerGroups = new Map<string, TradeRecord[]>();
  for (const t of settled) {
    const group = tickerGroups.get(t.ticker) ?? [];
    group.push(t);
    tickerGroups.set(t.ticker, group);
  }

  type ReconcileChunk = {
    checked: number;
    skipped: number;
    updated: number;
    details: SettlementReconcileResult["details"];
  };

  const chunks = await mapWithConcurrency(
    Array.from(tickerGroups.entries()),
    RECONCILE_SETTLEMENT_MARKET_CONCURRENCY,
    async ([ticker, tickerTrades]): Promise<ReconcileChunk> => {
      const checked = tickerTrades.length;
      const kalshiEligible = tradesEligibleForKalshiTickerSettlement(tickerTrades);

      const batch: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
      const details: SettlementReconcileResult["details"] = [];

      const real = await fetchReal(ticker);
      if (
        real &&
        kalshiEligible.length > 0 &&
        firestoreCostMatchesKalshiSettlement(kalshiEligible, real)
      ) {
        const allocated = allocateSettlementPnlAcrossTrades(
          kalshiEligible,
          real.pnl,
        );
        const applied = applyPnlUpdates(ticker, kalshiEligible, allocated, "kalshi");
        batch.push(...applied.batch);
        details.push(...applied.details);
      } else if (real && kalshiEligible.length > 0) {
        log.debug("Reconcile: skip Kalshi ticker P&L — cost mismatch", {
          ticker,
          firestoreCost: kalshiEligible.reduce((s, t) => s + t.totalCost, 0),
          kalshiCost: real.costDollars,
        });
      }

      const needsComputedFallback = tickerTrades.some(
        tradeNeedsComputedMarketFallback,
      );

      if (needsComputedFallback) {
        try {
          const market = await fetchMarket(ticker);
          const result = market.result ?? null;
          if (result === "yes" || result === "no") {
            const fallbackPnl = buildComputedFallbackPnl(tickerTrades, result);
            const applied = applyPnlUpdates(
              ticker,
              tickerTrades,
              fallbackPnl,
              "computed",
            );
            batch.push(...applied.batch);
            details.push(...applied.details);
          }
        } catch (err) {
          log.debug("Reconcile: failed to load market result", {
            ticker,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      if (batch.length > 0) {
        await updateTradesBatch(batch);
      }

      return {
        checked,
        skipped: checked - batch.length,
        updated: batch.length,
        details,
      };
    },
  );

  let checked = 0;
  let updated = 0;
  let skipped = 0;
  const details: SettlementReconcileResult["details"] = [];
  for (const c of chunks) {
    checked += c.checked;
    skipped += c.skipped;
    updated += c.updated;
    details.push(...c.details);
  }

  log.info("Settlement P&L reconciliation complete", {
    checked,
    updated,
    skipped,
    tickers: tickerGroups.size,
  });

  return { checked, updated, skipped, details };
}

/**
 * After settlement P&L patches land in Firestore, refresh daily realized P&amp;L in `bot/state`
 * and persisted risk (matches legacy `reconcileSettlementPnl` tail).
 */
export async function finalizeSettlementReconcileState(): Promise<void> {
  const state = await loadState();
  const tradesAfter = await loadTrades();
  state.dailyNetRealizedPnl = sumSettledPnlForEtDay(tradesAfter);
  await saveState(state);
  const openPositions = await loadPositions();
  await saveRisk(new RiskManager(state, openPositions).getStatus());
}

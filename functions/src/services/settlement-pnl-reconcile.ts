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

/** Parallel market lookups for computed P&L fallback only. */
const RECONCILE_SETTLEMENT_MARKET_CONCURRENCY = 3;

const PNL_EPSILON = 0.005;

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
 * For settled trades, prefer Kalshi settlements API P&L (per ticker, cost-allocated).
 * Falls back to hold-to-expiry math only for rows with missing P&L.
 * Early-exit rows (sell sync) are never overwritten.
 */
export async function reconcileSettlementPnlAgainstMarkets(
  trades: TradeRecord[],
  fetchMarket: (ticker: string) => Promise<Market>,
  options?: ReconcileSettlementPnlOptions,
): Promise<SettlementReconcileResult> {
  const settled = trades.filter((t) => t.status === "settled");

  const settlementByTicker =
    options?.settlementByTicker ??
    (await fetchAllSettlementPnlByTicker({
      minTs: minSettlementTsFromTrades(settled),
      pageDelayMs: options?.settlementsPageDelayMs,
    }));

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
      const eligible = tickerTrades.filter((t) => !isEarlyExitSettledTrade(t));
      const skippedEarlyExit = tickerTrades.length - eligible.length;

      if (eligible.length === 0) {
        return {
          checked,
          skipped: skippedEarlyExit,
          updated: 0,
          details: [],
        };
      }

      const batch: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
      const details: SettlementReconcileResult["details"] = [];

      const real = await fetchReal(ticker);
      if (real) {
        const allocated = allocateSettlementPnlAcrossTrades(eligible, real.pnl);
        const applied = applyPnlUpdates(ticker, eligible, allocated, "kalshi");
        batch.push(...applied.batch);
        details.push(...applied.details);
        if (batch.length > 0) {
          await updateTradesBatch(batch);
        }
        return {
          checked,
          skipped: skippedEarlyExit,
          updated: batch.length,
          details,
        };
      }

      try {
        const market = await fetchMarket(ticker);
        const result = market.result ?? null;
        if (result !== "yes" && result !== "no") {
          log.debug("Reconcile: market result unavailable", { ticker, result });
          return {
            checked,
            skipped: skippedEarlyExit + eligible.length,
            updated: 0,
            details: [],
          };
        }

        const fallbackPnl = new Map<string, number>();
        for (const trade of eligible) {
          if (trade.pnl != null) continue;
          fallbackPnl.set(trade.id, computeTradeSettlementPnl(trade, result));
        }
        const applied = applyPnlUpdates(
          ticker,
          eligible,
          fallbackPnl,
          "computed",
        );
        batch.push(...applied.batch);
        details.push(...applied.details);
        if (batch.length > 0) {
          await updateTradesBatch(batch);
        }
        return {
          checked,
          skipped:
            skippedEarlyExit + eligible.length - fallbackPnl.size,
          updated: batch.length,
          details,
        };
      } catch (err) {
        log.debug("Reconcile: failed to load market result", {
          ticker,
          error: err instanceof Error ? err.message : String(err),
        });
        return {
          checked,
          skipped: skippedEarlyExit + eligible.length,
          updated: 0,
          details: [],
        };
      }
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

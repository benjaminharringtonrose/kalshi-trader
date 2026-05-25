import type { Fill, Market } from "kalshi-typescript";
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
  fetchAllSettlementPnlByTicker,
  minSettlementTsFromTrades,
  type RealSettlementPnl,
} from "./kalshi-settlement-pnl";
import {
  buildFillsByOrderId,
  buildTickerReconcilePlan,
  type SettlementPnlSource,
} from "./settlement-pnl-strategy";

export {
  computeTradeSettlementPnl,
  isExternalImportTrade,
  tradeNeedsComputedMarketFallback,
  tradesEligibleForKalshiTickerSettlement,
} from "./settlement-pnl-strategy";

const log = createLogger("settlement-pnl-reconcile");

/** Serial market lookups for computed P&L fallback (throttled in market-lookup). */
const RECONCILE_SETTLEMENT_MARKET_CONCURRENCY = 1;

/** @deprecated Prefer fill-aware {@link buildTickerReconcilePlan}. */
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

export type SettlementReconcileResult = {
  checked: number;
  updated: number;
  skipped: number;
  details: {
    tradeId: string;
    ticker: string;
    oldPnl: number;
    newPnl: number;
    source: SettlementPnlSource;
    strategy?: string;
  }[];
};

export type ReconcileSettlementPnlOptions = {
  settlementByTicker?: Map<string, RealSettlementPnl>;
  fetchRealSettlement?: (ticker: string) => Promise<RealSettlementPnl | null>;
  settlementsPageDelayMs?: number;
  /** Kalshi fills from the same refresh pass (order-id keyed). */
  fills?: Fill[];
};

function applyPnlUpdates(
  ticker: string,
  trades: TradeRecord[],
  newPnlByTradeId: Map<string, number>,
  source: SettlementPnlSource,
  strategy?: string,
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
    if (Math.abs(newPnl - oldPnl) < 0.005) continue;
    batch.push({ id: trade.id, patch: { pnl: newPnl } });
    details.push({ tradeId: trade.id, ticker, oldPnl, newPnl, source, strategy });
    log.info("Reconcile: updated trade P&L", {
      tradeId: trade.id,
      ticker,
      oldPnl: oldPnl.toFixed(2),
      newPnl: newPnl.toFixed(2),
      source,
      strategy,
    });
  }
  return { batch, details };
}

/**
 * Settled-trade P&L reconcile using Kalshi settlements + fills in the market window.
 */
export async function reconcileSettlementPnlAgainstMarkets(
  trades: TradeRecord[],
  fetchMarket: (ticker: string) => Promise<Market>,
  options?: ReconcileSettlementPnlOptions,
): Promise<SettlementReconcileResult> {
  const settled = trades.filter((t) => t.status === "settled");
  const fillsByOrderId = buildFillsByOrderId(options?.fills ?? []);

  log.info("Settlement P&L reconcile: loading Kalshi settlements", {
    fillCount: options?.fills?.length ?? 0,
  });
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
      const batch: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
      const details: SettlementReconcileResult["details"] = [];

      const real = await fetchReal(ticker);
      let plan = buildTickerReconcilePlan({
        tickerTrades,
        settlement: real,
        marketResult: null,
        fillsByOrderId,
      });

      if (plan.needsMarketResult) {
        try {
          const market = await fetchMarket(ticker);
          const result = market.result ?? null;
          if (result === "yes" || result === "no") {
            plan = buildTickerReconcilePlan({
              tickerTrades,
              settlement: real,
              marketResult: result,
              fillsByOrderId,
            });
          }
        } catch (err) {
          log.debug("Reconcile: failed to load market result", {
            ticker,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      if (plan.pnlByTradeId.size > 0) {
        log.debug("Reconcile: ticker plan", {
          ticker,
          strategy: plan.strategy,
          reason: plan.reason,
          updates: plan.pnlByTradeId.size,
        });
      } else if (real) {
        log.debug("Reconcile: no P&L updates for ticker", {
          ticker,
          strategy: plan.strategy,
          reason: plan.reason,
        });
      }

      const applied = applyPnlUpdates(
        ticker,
        tickerTrades,
        plan.pnlByTradeId,
        plan.source,
        plan.strategy,
      );
      batch.push(...applied.batch);
      details.push(...applied.details);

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

export async function finalizeSettlementReconcileState(): Promise<void> {
  const state = await loadState();
  const tradesAfter = await loadTrades();
  state.dailyNetRealizedPnl = sumSettledPnlForEtDay(tradesAfter, undefined, {
    excludeExternal: true,
  });
  await saveState(state);
  const openPositions = await loadPositions();
  await saveRisk(new RiskManager(state, openPositions).getStatus());
}

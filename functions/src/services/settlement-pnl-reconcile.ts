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

const log = createLogger("settlement-pnl-reconcile");

/** Parallel market lookups for P&L reconcile (distinct tickers). */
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
  }[];
};

/**
 * For all settled trades, compare stored P&L to payout implied by Kalshi market result.
 * Batches writes only where stored P&L differs materially.
 *
 * `fetchMarket` may be cached per ticker (e.g. manual dashboard sync + settlement in one HTTP round-trip).
 */
export async function reconcileSettlementPnlAgainstMarkets(
  trades: TradeRecord[],
  fetchMarket: (ticker: string) => Promise<Market>,
): Promise<SettlementReconcileResult> {
  const settled = trades.filter((t) => t.status === "settled");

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
      try {
        const market = await fetchMarket(ticker);
        const result = market.result ?? null;
        if (result !== "yes" && result !== "no") {
          log.debug("Reconcile: market result unavailable", { ticker, result });
          return { checked, skipped: tickerTrades.length, updated: 0, details: [] };
        }
        const batch: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
        const details: SettlementReconcileResult["details"] = [];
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

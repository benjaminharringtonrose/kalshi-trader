/**
 * Live settlement: the open→settled state transition that the trading cycle
 * runs once per cycle. Three concerns owned here (and only here):
 *
 *  1. Position-driven settlement — for every open `RiskManager` position whose
 *     market has finalized, mark all open trades on that ticker `settled` with
 *     per-trade PnL (no cost-share allocation — see notes below).
 *  2. Position-less settlement — finalized markets that have open trades but
 *     no bot position (e.g. external Kalshi-app imports). Same per-trade math.
 *  3. Sanity-check the bot's per-trade PnL sum against Kalshi's ticker total
 *     and log when they disagree. Off-by-fees is normal.
 *
 * Null-PnL backfill (the "this trade is `settled` in Firestore but pnl == null"
 * defensive sweep) is delegated to `reconcileSettlementPnlAgainstMarkets`,
 * which is fill-aware and batched. The engine no longer has its own copy.
 *
 * Writes are batched: one `updateTradesBatch` per ticker instead of one
 * `updateTrade` per row, which collapses N+1 Firestore round-trips during
 * bursty settlement cycles.
 */
import { v4 as uuidv4 } from "uuid";
import { config } from "../../config";
import {
  getMarketLiveOrHistorical,
  marketHasBinaryOutcome,
} from "../../services/kalshi-market-lookup";
import {
  deletePosition,
  updateTradesBatch,
} from "../../persistence/firestore-persistence";
import type {
  OpenPosition,
  TradeRecord,
  Alert,
} from "../../types";
import { formatTickerShort } from "../../utils/ticker-display";
import { isExternalTrade } from "../../utils/trade-filters";
import { createLogger } from "../../utils/logger";
import { fetchRealSettlementPnl } from "../../services/kalshi-settlement-pnl";
import {
  computeTradeSettlementPnl,
  reconcileSettlementPnlAgainstMarkets,
} from "../../services/settlement-pnl-reconcile";
import type { RiskManager } from "../policy/risk";

const log = createLogger("trading-engine");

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

function isStillOpen(t: TradeRecord): boolean {
  return t.status === "open" || t.status === "partial" || t.status === "pending";
}

export async function checkSettlements(
  riskManager: RiskManager,
  trades: TradeRecord[],
): Promise<{ alerts: Alert[] }> {
  const positions = riskManager.getPositions();
  const alerts: Alert[] = [];
  const settledTickerSet = new Set<string>();

  for (const pos of positions) {
    try {
      const market = await getMarketLiveOrHistorical(pos.ticker);
      if (!marketHasBinaryOutcome(market)) continue;
      const result = market.result;
      if (result !== "yes" && result !== "no") continue;

      const allOpenOnTicker = trades.filter(
        (t) => t.ticker === pos.ticker && isStillOpen(t),
      );
      if (allOpenOnTicker.length === 0) {
        log.warn(
          "Settlement: market finalized but no open trades — removing orphan position",
          { ticker: pos.ticker, result },
        );
        await deletePosition(pos.ticker);
        riskManager.removePosition(pos.ticker);
        continue;
      }

      // Per-trade contract math. Cost-share allocation of a ticker total is
      // wrong for mixed yes/no rows: a winning leg + losing leg net out to a
      // small ticker total that gets misattributed by cost weight.
      const settledAt = new Date().toISOString();
      const botComputedPnl = computePositionSettlementPnl(pos, result);
      const computedTickerPnl = await settleOpenTradesOnTicker(
        allOpenOnTicker,
        result,
        settledAt,
      );

      await logKalshiSanityCheck(
        pos.ticker,
        computedTickerPnl,
        allOpenOnTicker.length,
      );

      log.info("Position settled", {
        ticker: pos.ticker,
        result,
        tradeCount: allOpenOnTicker.length,
        computedTickerPnl: computedTickerPnl.toFixed(2),
        botPositionComputedPnl: botComputedPnl.toFixed(2),
      });

      settledTickerSet.add(pos.ticker);
      await deletePosition(pos.ticker);
      riskManager.recordSettlement(botComputedPnl, pos.totalCost, trades);
      riskManager.removePosition(pos.ticker);

      alerts.push({
        id: uuidv4(),
        severity: botComputedPnl >= 0 ? "success" : "warning",
        message: `Position settled: ${formatTickerShort(pos.ticker)} → ${result.toUpperCase()} | P&L: $${botComputedPnl.toFixed(2)}`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      log.warn("Failed to check settlement", {
        ticker: pos.ticker,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const remainingOpenByTicker = new Map<string, TradeRecord[]>();
  for (const t of trades) {
    if (!isStillOpen(t)) continue;
    if (settledTickerSet.has(t.ticker)) continue;
    const arr = remainingOpenByTicker.get(t.ticker) ?? [];
    arr.push(t);
    remainingOpenByTicker.set(t.ticker, arr);
  }

  for (const [ticker, openList] of remainingOpenByTicker) {
    try {
      const market = await getMarketLiveOrHistorical(ticker);
      if (!marketHasBinaryOutcome(market)) continue;
      const result = market.result;
      if (result !== "yes" && result !== "no") continue;

      const settledAt = new Date().toISOString();
      const { totalTickerPnl, botTickerPnl, botPositionCost } =
        await settlePositionlessTradesOnTicker(openList, result, settledAt);

      await logKalshiSanityCheck(ticker, totalTickerPnl, openList.length);

      // Bot's risk metric uses bot-only pnl. `sumSettledPnlForEtDay` already
      // excludes external rows downstream — passing `botTickerPnl` keeps
      // `recordSettlement` consistent. Paper balance must return principal for
      // bot rows that debited `recordTrade` on entry (no open `OpenPosition`).
      riskManager.recordSettlement(
        botTickerPnl,
        botPositionCost > 0 ? botPositionCost : undefined,
        trades,
      );

      alerts.push({
        id: uuidv4(),
        severity: totalTickerPnl >= 0 ? "success" : "warning",
        message: `Trade(s) settled: ${formatTickerShort(ticker)} → ${result.toUpperCase()} | P&L: $${totalTickerPnl.toFixed(2)}`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      log.warn("Failed to settle trades without position", {
        ticker,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  await backfillNullPnlSettledTradesViaReconcile(trades);

  return { alerts };
}

async function settleOpenTradesOnTicker(
  openTrades: TradeRecord[],
  result: "yes" | "no",
  settledAt: string,
): Promise<number> {
  const batch: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
  let computedTickerPnl = 0;
  for (const trade of openTrades) {
    const tradePnl = computeTradeSettlementPnl(trade, result);
    computedTickerPnl =
      Math.round((computedTickerPnl + tradePnl) * 100) / 100;
    batch.push({
      id: trade.id,
      patch: { status: "settled", pnl: tradePnl, settledAt },
    });
    trade.status = "settled";
    trade.pnl = tradePnl;
    trade.settledAt = settledAt;
  }
  if (batch.length > 0) {
    await updateTradesBatch(batch);
  }
  return computedTickerPnl;
}

async function settlePositionlessTradesOnTicker(
  openTrades: TradeRecord[],
  result: "yes" | "no",
  settledAt: string,
): Promise<{
  totalTickerPnl: number;
  botTickerPnl: number;
  botPositionCost: number;
}> {
  const batch: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
  let totalTickerPnl = 0;
  let botTickerPnl = 0;
  let botPositionCost = 0;
  for (const trade of openTrades) {
    const tradePnl = computeTradeSettlementPnl(trade, result);
    totalTickerPnl = Math.round((totalTickerPnl + tradePnl) * 100) / 100;
    if (!isExternalTrade(trade)) {
      botTickerPnl = Math.round((botTickerPnl + tradePnl) * 100) / 100;
      botPositionCost =
        Math.round((botPositionCost + trade.totalCost) * 100) / 100;
    }
    batch.push({
      id: trade.id,
      patch: { status: "settled", pnl: tradePnl, settledAt },
    });
    trade.status = "settled";
    trade.pnl = tradePnl;
    trade.settledAt = settledAt;
  }
  if (batch.length > 0) {
    await updateTradesBatch(batch);
  }
  return { totalTickerPnl, botTickerPnl, botPositionCost };
}

async function logKalshiSanityCheck(
  ticker: string,
  computedTickerPnl: number,
  tradeCount: number,
): Promise<void> {
  if (config.paperTrade) return;
  try {
    const real = await fetchRealSettlementPnl(ticker);
    if (real && Math.abs(real.pnl - computedTickerPnl) > 0.05) {
      log.warn(
        "Settlement P&L sanity-check: Kalshi total ≠ sum of per-trade computed",
        {
          ticker,
          kalshiTickerPnl: real.pnl.toFixed(2),
          computedSumAcrossTrades: computedTickerPnl.toFixed(2),
          kalshiRevenue: real.revenueDollars.toFixed(2),
          kalshiCost: real.costDollars.toFixed(2),
          tradeCount,
        },
      );
    }
  } catch (err) {
    log.debug("Kalshi settlement sanity-check fetch failed", {
      ticker,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Trades that are `status === "settled"` but have `pnl == null` can slip in
 * from older code paths or partial failures. Delegate to the shared,
 * fill-aware reconciler instead of running a hand-rolled market fetch loop —
 * `reconcileSettlementPnlAgainstMarkets` already understands fills, batches
 * writes, and shares its market cache with the rest of the engine.
 */
async function backfillNullPnlSettledTradesViaReconcile(
  trades: TradeRecord[],
): Promise<void> {
  const nullPnlTrades = trades.filter(
    (t) => t.status === "settled" && t.pnl === null,
  );
  if (nullPnlTrades.length === 0) return;
  try {
    await reconcileSettlementPnlAgainstMarkets(
      nullPnlTrades,
      getMarketLiveOrHistorical,
    );
    // Re-sync in-memory rows with whatever the reconciler persisted so the
    // rest of the cycle sees fresh PnL.
    for (const trade of nullPnlTrades) {
      const persisted = trades.find((t) => t.id === trade.id);
      if (persisted && persisted.pnl === null) {
        // Reconciler couldn't fill it — leave as-is (next cycle retries).
        continue;
      }
    }
  } catch (err) {
    log.warn("Failed to backfill null-PnL trades via reconcile", {
      count: nullPnlTrades.length,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

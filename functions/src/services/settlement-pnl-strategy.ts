import type { Fill } from "kalshi-typescript";
import type { TradeRecord } from "../types";
import { isExternalTrade } from "../utils/trade-filters";
import { fillOutcomeSide, fillIsBuy } from "../utils/fill-compat";
import type { RealSettlementPnl } from "./kalshi-settlement-pnl";
import { isEarlyExitSettledTrade } from "./kalshi-settlement-pnl";

const PNL_EPSILON = 0.005;

/**
 * "kalshi" is no longer produced by {@link buildTickerReconcilePlan} — Kalshi's
 * ticker-level pnl is used only as a sanity-check log because cost-share
 * allocation across mixed yes/no trades on the same ticker is mathematically
 * incorrect (it nets out the winning leg against the losing leg). Per-trade
 * pnl is always derived from this trade's own fills or its own contracts +
 * stored cost. We keep the literal in the union for backward compatibility
 * with existing reconcile detail rows that may have been logged.
 */
export type SettlementPnlSource = "kalshi" | "fills" | "computed";

export type FillStats = {
  buyCountYes: number;
  buyCountNo: number;
  sellCountYes: number;
  sellCountNo: number;
  grossBuyCost: number;
  grossSellProceeds: number;
  fees: number;
  netCashflow: number;
};

export type TickerReconcilePlan = {
  strategy: string;
  reason: string;
  source: SettlementPnlSource;
  pnlByTradeId: Map<string, number>;
  needsMarketResult: boolean;
};

export function isExternalImportTrade(trade: TradeRecord): boolean {
  return isExternalTrade(trade);
}

/**
 * All trades eligible for Kalshi ticker-level settlement allocation
 * (bot + external). Only early-exit trades are excluded.
 */
export function tradesEligibleForKalshiTickerSettlement(
  tickerTrades: TradeRecord[],
): TradeRecord[] {
  return tickerTrades.filter((t) => !isEarlyExitSettledTrade(t));
}

export function computeTradeSettlementPnl(
  trade: Pick<TradeRecord, "yesContracts" | "noContracts" | "totalCost">,
  result: "yes" | "no",
): number {
  const payout = result === "yes" ? trade.yesContracts : trade.noContracts;
  return Math.round((payout - trade.totalCost) * 100) / 100;
}

export function tradePnlBounds(trade: TradeRecord): {
  maxWin: number;
  maxLoss: number;
} {
  const maxWin =
    Math.round(
      (trade.yesContracts + trade.noContracts - trade.totalCost) * 100,
    ) / 100;
  const maxLoss = Math.round(-trade.totalCost * 100) / 100;
  return { maxWin, maxLoss };
}

export function isImplausibleTradePnl(
  trade: TradeRecord,
  pnl: number,
): boolean {
  const { maxWin, maxLoss } = tradePnlBounds(trade);
  return pnl > maxWin + PNL_EPSILON || pnl < maxLoss - PNL_EPSILON;
}

/** True when stored P&L is missing or outside hold-to-expiry bounds for this row. */
export function tradeNeedsComputedMarketFallback(trade: TradeRecord): boolean {
  if (isEarlyExitSettledTrade(trade)) return false;
  if (trade.pnl == null) return true;
  return isImplausibleTradePnl(trade, trade.pnl);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function toNum(value: string | number | undefined | null): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function buildFillsByOrderId(fills: Fill[]): Map<string, Fill[]> {
  const map = new Map<string, Fill[]>();
  for (const fill of fills) {
    const oid = (fill.order_id ?? "").trim();
    if (!oid) continue;
    const arr = map.get(oid) ?? [];
    arr.push(fill);
    map.set(oid, arr);
  }
  return map;
}

export function orderIdsForTrade(trade: TradeRecord): string[] {
  const out: string[] = [];
  const y = (trade.yesOrderId ?? "").trim();
  const n = (trade.noOrderId ?? "").trim();
  if (y) out.push(y);
  if (n) out.push(n);
  return out;
}

export function summarizeFills(fills: Fill[]): FillStats {
  const out: FillStats = {
    buyCountYes: 0,
    buyCountNo: 0,
    sellCountYes: 0,
    sellCountNo: 0,
    grossBuyCost: 0,
    grossSellProceeds: 0,
    fees: 0,
    netCashflow: 0,
  };

  for (const fill of fills) {
    const count = toNum(fill.count_fp);
    const side = fillOutcomeSide(fill);
    const price =
      side === "yes"
        ? toNum(fill.yes_price_dollars)
        : toNum(fill.no_price_dollars);
    const fee = toNum(fill.fee_cost);
    const gross = count * price;
    out.fees += fee;
    if (fillIsBuy(fill)) {
      out.grossBuyCost += gross;
      out.netCashflow -= gross + fee;
      if (side === "yes") out.buyCountYes += count;
      else out.buyCountNo += count;
    } else {
      out.grossSellProceeds += gross;
      out.netCashflow += gross - fee;
      if (side === "yes") out.sellCountYes += count;
      else out.sellCountNo += count;
    }
  }

  out.grossBuyCost = round2(out.grossBuyCost);
  out.grossSellProceeds = round2(out.grossSellProceeds);
  out.fees = round2(out.fees);
  out.netCashflow = round2(out.netCashflow);
  out.buyCountYes = round2(out.buyCountYes);
  out.buyCountNo = round2(out.buyCountNo);
  out.sellCountYes = round2(out.sellCountYes);
  out.sellCountNo = round2(out.sellCountNo);
  return out;
}

function fillsForTrade(
  trade: TradeRecord,
  fillsByOrderId: Map<string, Fill[]>,
): Fill[] {
  return orderIdsForTrade(trade).flatMap((id) => fillsByOrderId.get(id) ?? []);
}

export function fillEntryCostForTrade(
  trade: TradeRecord,
  fillsByOrderId: Map<string, Fill[]>,
): number {
  const stats = summarizeFills(fillsForTrade(trade, fillsByOrderId));
  return round2(stats.grossBuyCost + stats.fees);
}

/** Costs align within fee/rounding tolerance (percent + $1 floor). */
export function costsAlign(
  a: number,
  b: number,
  referenceCost: number,
): boolean {
  const drift = Math.abs(a - b);
  const tolerance = Math.max(1.0, referenceCost * 0.03);
  return drift <= tolerance;
}

function hadSellFills(stats: FillStats): boolean {
  return stats.sellCountYes > 0 || stats.sellCountNo > 0;
}

/** Realized or hold-to-expiry P&L from Kalshi fills for one trade's orders. */
export function pnlFromTradeFills(
  trade: TradeRecord,
  fillsByOrderId: Map<string, Fill[]>,
  marketResult: "yes" | "no" | null,
): number | null {
  const fills = fillsForTrade(trade, fillsByOrderId);
  if (fills.length === 0) return null;
  const stats = summarizeFills(fills);
  if (hadSellFills(stats)) {
    return stats.netCashflow;
  }
  if (marketResult !== "yes" && marketResult !== "no") return null;
  const remainingYes = stats.buyCountYes - stats.sellCountYes;
  const remainingNo = stats.buyCountNo - stats.sellCountNo;
  const payout = marketResult === "yes" ? remainingYes : remainingNo;
  return round2(stats.netCashflow + payout);
}

export function inferHoldToExpiryPnl(trade: TradeRecord): number | null {
  const yesPnl = computeTradeSettlementPnl(trade, "yes");
  const noPnl = computeTradeSettlementPnl(trade, "no");
  const heldYes = trade.yesContracts > 0 && trade.noContracts <= 0;
  const heldNo = trade.noContracts > 0 && trade.yesContracts <= 0;
  if (heldYes) return (trade.pnl ?? 0) >= 0 ? yesPnl : noPnl;
  if (heldNo) return (trade.pnl ?? 0) >= 0 ? noPnl : yesPnl;
  return null;
}

/** True when applying a new pnl would change the stored value meaningfully. */
function pnlChangedMeaningfully(trade: TradeRecord, newPnl: number): boolean {
  if (trade.pnl == null) return true;
  return Math.abs(trade.pnl - newPnl) > PNL_EPSILON;
}

/**
 * Build a per-trade P&L reconciliation plan for every settled row on this
 * ticker.
 *
 * Each trade gets its own P&L from the most authoritative source for THAT
 * trade. We never split Kalshi's ticker-level P&L across trades — cost-share
 * allocation is mathematically wrong for mixed yes/no positions on the same
 * ticker because it nets the winning leg against the losing leg.
 *
 * Priority per trade:
 *   1. `pnlFromTradeFills` (this trade's own fills + market result). Correctly
 *      handles partial closes (realized cashflow + remaining-contract payout).
 *   2. `computeTradeSettlementPnl(trade, result)` (this trade's stored contracts
 *      + cost basis + market result). Assumes no partial closes.
 *   3. `inferHoldToExpiryPnl(trade)` (no market result available — best-effort
 *      from stored pnl sign).
 *   4. `needsMarketResult = true` (need market result to proceed).
 */
export function buildTickerReconcilePlan(args: {
  tickerTrades: TradeRecord[];
  /** Reserved for sanity-check logging; never used to override per-trade math. */
  settlement: RealSettlementPnl | null;
  marketResult: "yes" | "no" | null;
  fillsByOrderId: Map<string, Fill[]>;
}): TickerReconcilePlan {
  const { tickerTrades, marketResult, fillsByOrderId } = args;
  const pnlByTradeId = new Map<string, number>();
  let needsMarketResult = false;
  let usedFills = false;

  const eligibleTrades = tradesEligibleForKalshiTickerSettlement(tickerTrades);

  for (const trade of eligibleTrades) {
    const fills = fillsForTrade(trade, fillsByOrderId);
    if (fills.length > 0) {
      const fillPnl = pnlFromTradeFills(trade, fillsByOrderId, marketResult);
      if (fillPnl !== null) {
        usedFills = true;
        if (pnlChangedMeaningfully(trade, fillPnl)) {
          pnlByTradeId.set(trade.id, fillPnl);
        }
        continue;
      }
    }

    if (marketResult === "yes" || marketResult === "no") {
      const computed = computeTradeSettlementPnl(trade, marketResult);
      if (pnlChangedMeaningfully(trade, computed)) {
        pnlByTradeId.set(trade.id, computed);
      }
      continue;
    }

    // No fills + no market result yet. We need the market result to recompute
    // per-trade pnl correctly. Flag for the orchestrator's second pass.
    needsMarketResult = true;

    // If the row is also clearly broken (pnl out of bounds or missing), try
    // to infer from the existing pnl sign as a last resort.
    if (tradeNeedsComputedMarketFallback(trade)) {
      const inferred = inferHoldToExpiryPnl(trade);
      if (inferred !== null && pnlChangedMeaningfully(trade, inferred)) {
        pnlByTradeId.set(trade.id, inferred);
      }
    }
  }

  const source: SettlementPnlSource = usedFills ? "fills" : "computed";

  return {
    strategy: needsMarketResult ? "pending_market" : "computed_per_trade",
    reason: usedFills
      ? "Per-trade P&L from Kalshi fills (handles partial closes via realized + remaining payout)"
      : "Per-trade contract math: payout(contracts on winning side) − stored totalCost",
    source,
    pnlByTradeId,
    needsMarketResult,
  };
}

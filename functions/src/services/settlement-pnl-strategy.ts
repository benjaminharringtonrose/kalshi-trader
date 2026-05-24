import type { Fill } from "kalshi-typescript";
import type { TradeRecord } from "../types";
import { isExternalTrade } from "../utils/trade-filters";
import type { RealSettlementPnl } from "./kalshi-settlement-pnl";
import {
  allocateSettlementPnlAcrossTrades,
  isEarlyExitSettledTrade,
} from "./kalshi-settlement-pnl";

const PNL_EPSILON = 0.005;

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

/** Kalshi portfolio import rows — ticker-level settlement must not apply to these. */
export function isExternalImportTrade(trade: TradeRecord): boolean {
  return isExternalTrade(trade);
}

export function tradesEligibleForKalshiTickerSettlement(
  tickerTrades: TradeRecord[],
): TradeRecord[] {
  return tickerTrades.filter(
    (t) => !isEarlyExitSettledTrade(t) && !isExternalImportTrade(t),
  );
}

export function computeTradeSettlementPnl(
  trade: TradeRecord,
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
    const price =
      fill.side === "yes"
        ? toNum(fill.yes_price_dollars)
        : toNum(fill.no_price_dollars);
    const fee = toNum(fill.fee_cost);
    const gross = count * price;
    out.fees += fee;
    if (fill.action === "buy") {
      out.grossBuyCost += gross;
      out.netCashflow -= gross + fee;
      if (fill.side === "yes") out.buyCountYes += count;
      else out.buyCountNo += count;
    } else {
      out.grossSellProceeds += gross;
      out.netCashflow += gross - fee;
      if (fill.side === "yes") out.sellCountYes += count;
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

function allocateKalshiPnlByWeights(
  trades: TradeRecord[],
  totalPnl: number,
  weightFor: (trade: TradeRecord) => number,
): Map<string, number> {
  const weights = trades.map((t) => Math.max(0, weightFor(t)));
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  if (totalWeight <= 0) {
    return allocateSettlementPnlAcrossTrades(trades, totalPnl);
  }
  const out = new Map<string, number>();
  let allocated = 0;
  for (let i = 0; i < trades.length; i++) {
    const trade = trades[i]!;
    const w = weights[i]!;
    let tradePnl: number;
    if (i === trades.length - 1) {
      tradePnl = round2(totalPnl - allocated);
    } else {
      tradePnl = round2((totalPnl * w) / totalWeight);
      allocated += tradePnl;
    }
    out.set(trade.id, tradePnl);
  }
  return out;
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

function shouldApplyPnl(
  trade: TradeRecord,
  newPnl: number,
  forceExternalRepair: boolean,
): boolean {
  if (forceExternalRepair) return true;
  if (trade.pnl == null) return true;
  return Math.abs(trade.pnl - newPnl) > PNL_EPSILON;
}

export function buildTickerReconcilePlan(args: {
  tickerTrades: TradeRecord[];
  settlement: RealSettlementPnl | null;
  marketResult: "yes" | "no" | null;
  fillsByOrderId: Map<string, Fill[]>;
}): TickerReconcilePlan {
  const { tickerTrades, settlement, marketResult, fillsByOrderId } = args;
  const pnlByTradeId = new Map<string, number>();
  let needsMarketResult = false;

  for (const trade of tickerTrades) {
    if (isEarlyExitSettledTrade(trade)) continue;

    if (isExternalImportTrade(trade)) {
      const fillPnl = pnlFromTradeFills(trade, fillsByOrderId, marketResult);
      if (fillPnl !== null && tradeNeedsComputedMarketFallback(trade)) {
        pnlByTradeId.set(trade.id, fillPnl);
        continue;
      }
      if (
        marketResult === "yes" ||
        marketResult === "no"
      ) {
        if (tradeNeedsComputedMarketFallback(trade)) {
          pnlByTradeId.set(
            trade.id,
            computeTradeSettlementPnl(trade, marketResult),
          );
        }
      } else if (tradeNeedsComputedMarketFallback(trade)) {
        needsMarketResult = true;
      }
      continue;
    }
  }

  const botTrades = tradesEligibleForKalshiTickerSettlement(tickerTrades);

  // Per-order fill P&L (early exits, or repair rows with corrupt stored P&L).
  for (const trade of botTrades) {
    if (pnlByTradeId.has(trade.id)) continue;
    const fillPnl = pnlFromTradeFills(trade, fillsByOrderId, marketResult);
    const fills = fillsForTrade(trade, fillsByOrderId);
    if (fills.length === 0 || fillPnl === null) continue;
    const stats = summarizeFills(fills);
    const repair = tradeNeedsComputedMarketFallback(trade);
    const holdToExpiry =
      marketResult === "yes" || marketResult === "no";
    if (hadSellFills(stats) || (repair && holdToExpiry)) {
      if (shouldApplyPnl(trade, fillPnl, repair)) {
        pnlByTradeId.set(trade.id, fillPnl);
      }
    }
  }

  const botNeedingKalshi = botTrades.filter((t) => !pnlByTradeId.has(t.id));

  if (settlement && botNeedingKalshi.length > 0) {
    const firestoreCost = round2(
      botNeedingKalshi.reduce((s, t) => s + t.totalCost, 0),
    );
    const fillCost = round2(
      botNeedingKalshi.reduce(
        (s, t) => s + fillEntryCostForTrade(t, fillsByOrderId),
        0,
      ),
    );
    const hasFillCosts = botNeedingKalshi.some(
      (t) => fillsForTrade(t, fillsByOrderId).length > 0,
    );

    const kalshiAnchor = settlement.costDollars;
    const useFillCosts =
      hasFillCosts &&
      fillCost > 0 &&
      costsAlign(fillCost, kalshiAnchor, kalshiAnchor);
    const useFirestoreCosts = costsAlign(
      firestoreCost,
      kalshiAnchor,
      kalshiAnchor,
    );

    if (useFillCosts || useFirestoreCosts) {
      const allocated = allocateKalshiPnlByWeights(
        botNeedingKalshi,
        settlement.pnl,
        (t) =>
          useFillCosts
            ? fillEntryCostForTrade(t, fillsByOrderId) || t.totalCost
            : t.totalCost,
      );
      for (const [id, pnl] of allocated) {
        const trade = botNeedingKalshi.find((t) => t.id === id);
        if (!trade) continue;
        if (isImplausibleTradePnl(trade, pnl)) continue;
        if (shouldApplyPnl(trade, pnl, false)) {
          pnlByTradeId.set(id, pnl);
        }
      }
      // Do not return early — rows skipped as implausible still need fill/computed repair.
    } else if (hasFillCosts && marketResult) {
      for (const trade of botNeedingKalshi) {
        const fillPnl = pnlFromTradeFills(trade, fillsByOrderId, marketResult);
        if (
          fillPnl !== null &&
          shouldApplyPnl(trade, fillPnl, tradeNeedsComputedMarketFallback(trade)) &&
          fillsForTrade(trade, fillsByOrderId).length > 0
        ) {
          pnlByTradeId.set(trade.id, fillPnl);
        }
      }
      if (botNeedingKalshi.every((t) => pnlByTradeId.has(t.id))) {
        return {
          strategy: "fills_per_trade",
          reason:
            "Per-order Kalshi fills in this market window (Firestore/Kalshi totals diverged)",
          source: "fills",
          pnlByTradeId,
          needsMarketResult: false,
        };
      }
    }
  }

  // Computed hold-to-expiry for remaining rows (incl. inflated wins/losses).
  for (const trade of tickerTrades) {
    if (isEarlyExitSettledTrade(trade) || pnlByTradeId.has(trade.id)) continue;
    if (!tradeNeedsComputedMarketFallback(trade)) continue;
    if (marketResult === "yes" || marketResult === "no") {
      pnlByTradeId.set(
        trade.id,
        computeTradeSettlementPnl(trade, marketResult),
      );
      continue;
    }
    const inferred = inferHoldToExpiryPnl(trade);
    if (inferred !== null) {
      pnlByTradeId.set(trade.id, inferred);
    } else {
      needsMarketResult = true;
    }
  }

  const source: SettlementPnlSource = [...pnlByTradeId.keys()].some((id) => {
    const t = tickerTrades.find((x) => x.id === id);
    return t && !isExternalImportTrade(t) && fillsForTrade(t, fillsByOrderId).length > 0;
  })
    ? "fills"
    : "computed";

  return {
    strategy: needsMarketResult ? "pending_market" : "computed_per_trade",
    reason: "Per-trade contract math for rows still missing trusted P&L",
    source,
    pnlByTradeId,
    needsMarketResult,
  };
}

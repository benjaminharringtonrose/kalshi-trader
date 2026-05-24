import { describe, expect, it } from "vitest";
import type { Fill } from "kalshi-typescript";
import type { TradeRecord } from "../types";
import {
  buildFillsByOrderId,
  buildTickerReconcilePlan,
  costsAlign,
  fillEntryCostForTrade,
} from "../services/settlement-pnl-strategy";

function baseTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: "t1",
    ticker: "KXXRP15M-26APR052030-30",
    title: "",
    yesOrderId: "ord-1",
    noOrderId: "",
    yesPrice: 0.5,
    noPrice: 0,
    yesContracts: 80,
    noContracts: 0,
    totalCost: 39.36,
    totalFees: 0.4,
    edgePct: 0,
    status: "settled",
    pnl: 1,
    settledAt: "2026-04-05T20:35:00Z",
    marketCloseAt: "2026-04-05T20:30:00Z",
    createdAt: "2026-04-05T20:15:00Z",
    ...overrides,
  };
}

function buyFill(orderId: string, count: number, price: number, fee: number): Fill {
  return {
    order_id: orderId,
    action: "buy",
    side: "yes",
    count_fp: String(count),
    yes_price_dollars: String(price),
    no_price_dollars: "0",
    fee_cost: String(fee),
    ticker: "KXXRP15M-26APR052030-30",
    market_ticker: "KXXRP15M-26APR052030-30",
    fill_id: `fill-${orderId}`,
    created_time: "2026-04-05T20:15:00Z",
  } as Fill;
}

describe("costsAlign", () => {
  it("allows ~$1 drift on ~$38 cost", () => {
    expect(costsAlign(38.4, 39.36, 38.4)).toBe(true);
  });
});

describe("buildTickerReconcilePlan", () => {
  it("uses Kalshi settlement when fill costs match Kalshi (Firestore cost drift)", () => {
    const trade = baseTrade({ totalCost: 39.36, pnl: 99 });
    const fills = [buyFill("ord-1", 80, 0.475, 0.4)];
    const fillsByOrderId = buildFillsByOrderId(fills);
    expect(fillEntryCostForTrade(trade, fillsByOrderId)).toBe(38.4);

    const plan = buildTickerReconcilePlan({
      tickerTrades: [trade],
      settlement: { pnl: 4.2, revenueDollars: 42.6, costDollars: 38.4 },
      marketResult: "yes",
      fillsByOrderId,
    });

    expect(plan.strategy).toBe("kalshi_fills_cost");
    expect(plan.source).toBe("kalshi");
    expect(plan.pnlByTradeId.get("t1")).toBe(4.2);
  });

  it("uses per-trade fill P&L when Kalshi settlement does not match this trade", () => {
    const trade = baseTrade({ totalCost: 15, yesContracts: 20, pnl: null });
    const fills = [buyFill("ord-1", 20, 0.5, 0.1)];
    const plan = buildTickerReconcilePlan({
      tickerTrades: [trade],
      settlement: { pnl: 100, revenueDollars: 200, costDollars: 100 },
      marketResult: "yes",
      fillsByOrderId: buildFillsByOrderId(fills),
    });

    expect(plan.pnlByTradeId.get("t1")).toBe(9.9);
    expect(plan.strategy).toBe("fills_per_trade");
    expect(plan.source).toBe("fills");
  });
});

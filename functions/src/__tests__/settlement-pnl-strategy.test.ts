import { describe, expect, it } from "vitest";
import type { Fill } from "kalshi-typescript";
import type { TradeRecord } from "../types";
import {
  buildFillsByOrderId,
  buildTickerReconcilePlan,
  costsAlign,
  fillEntryCostForTrade,
  tradeNeedsComputedMarketFallback,
} from "../services/settlement-pnl-strategy";
import { fillOutcomeSide, fillIsBuy, fillIsSell } from "../utils/fill-compat";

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
  it("uses fill-based pnl (payout − fill cost) when fills + result are available", () => {
    const trade = baseTrade({ totalCost: 39.36, pnl: 3.5 });
    const fills = [buyFill("ord-1", 80, 0.475, 0.4)];
    const fillsByOrderId = buildFillsByOrderId(fills);
    expect(fillEntryCostForTrade(trade, fillsByOrderId)).toBe(38.4);

    const plan = buildTickerReconcilePlan({
      tickerTrades: [trade],
      settlement: { pnl: 4.2, revenueDollars: 42.6, costDollars: 38.4 },
      marketResult: "yes",
      fillsByOrderId,
    });

    expect(plan.source).toBe("fills");
    // payout(80 yes) − (38 grossBuyCost + 0.4 fee) = 80 − 38.4 = 41.6
    expect(plan.pnlByTradeId.get("t1")).toBe(41.6);
  });

  it("backfills null pnl from fills + market result", () => {
    const trade = baseTrade({ totalCost: 15, yesContracts: 20, pnl: null });
    const fills = [buyFill("ord-1", 20, 0.5, 0.1)];
    const plan = buildTickerReconcilePlan({
      tickerTrades: [trade],
      settlement: { pnl: 100, revenueDollars: 200, costDollars: 100 },
      marketResult: "yes",
      fillsByOrderId: buildFillsByOrderId(fills),
    });

    // payout 20 − (10 grossBuyCost + 0.1 fee) = 9.9
    expect(plan.pnlByTradeId.get("t1")).toBe(9.9);
    expect(plan.source).toBe("fills");
  });

  it("repairs implausible pnl with fills + market result", () => {
    const trade = baseTrade({
      ticker: "KXBTC15M-26APR141045-45",
      yesContracts: 62,
      totalCost: 45.52,
      pnl: -104.16,
      yesOrderId: "ord-1",
    });
    const fills = [buyFill("ord-1", 62, 0.734, 0.01)];
    const plan = buildTickerReconcilePlan({
      tickerTrades: [trade],
      settlement: { pnl: -45.52, revenueDollars: 0, costDollars: 45.52 },
      marketResult: "no",
      fillsByOrderId: buildFillsByOrderId(fills),
    });

    expect(tradeNeedsComputedMarketFallback(trade)).toBe(true);
    const pnl = plan.pnlByTradeId.get("t1");
    expect(pnl).toBeDefined();
    // result=no, no_contracts=0, payout 0 − (62*0.734 + 0.01) = -45.52
    expect(Math.abs(pnl! - -45.52)).toBeLessThan(0.05);
  });

  it("uses computeTradeSettlementPnl when fills are unavailable", () => {
    const trade = baseTrade({
      yesContracts: 62,
      totalCost: 45.52,
      pnl: -104.16,
    });
    const plan = buildTickerReconcilePlan({
      tickerTrades: [trade],
      settlement: null,
      marketResult: "no",
      fillsByOrderId: new Map(),
    });

    expect(plan.pnlByTradeId.get("t1")).toBe(-45.52);
    expect(plan.strategy).toBe("computed_per_trade");
  });

  it("does NOT cost-share allocate ticker total: each trade gets its own per-leg pnl", () => {
    // Same ticker, opposite sides: YES trade wins, NO trade loses.
    // Kalshi reports a single ticker total (sum of both legs). Cost-share
    // would put 3.8% on YES and 96.2% on NO of the negative ticker total —
    // making the WINNING leg show as a tiny loss. The fix: per-trade math.
    const yesTrade = baseTrade({
      id: "yes-trade",
      yesContracts: 861.98,
      noContracts: 0,
      totalCost: 39.4,
      pnl: -38.96, // stored from buggy reconcile
      yesOrderId: "",
      noOrderId: "",
      external: true,
      strategy: "kalshi-app",
    });
    const noTrade = baseTrade({
      id: "no-trade",
      yesContracts: 0,
      noContracts: 1140.4,
      totalCost: 989.81,
      pnl: -988.79, // stored from buggy reconcile
      yesOrderId: "",
      noOrderId: "",
      external: true,
      strategy: "kalshi-app",
    });
    const plan = buildTickerReconcilePlan({
      tickerTrades: [yesTrade, noTrade],
      settlement: {
        pnl: -1027.75,
        revenueDollars: 0,
        costDollars: 1027.75,
      },
      marketResult: "yes",
      fillsByOrderId: new Map(),
    });

    // YES leg wins: payout 861.98 − cost 39.4 = +822.58
    expect(plan.pnlByTradeId.get("yes-trade")).toBe(822.58);
    // NO leg loses: payout 0 − cost 989.81 = -989.81
    expect(plan.pnlByTradeId.get("no-trade")).toBe(-989.81);
  });

  it("does not allocate ticker-level Kalshi pnl across multiple trades on same side either", () => {
    // Two bot trades both on YES, market wins: each gets its own per-trade pnl
    // from contracts + cost, not a slice of Kalshi's ticker total.
    const trade1 = baseTrade({
      id: "t-small",
      yesContracts: 22,
      totalCost: 20,
      pnl: null,
    });
    const trade2 = baseTrade({
      id: "t-big",
      yesContracts: 310,
      totalCost: 300,
      pnl: null,
      external: true,
      strategy: "kalshi-app",
    });
    const plan = buildTickerReconcilePlan({
      tickerTrades: [trade1, trade2],
      settlement: { pnl: 11.18, revenueDollars: 331.7, costDollars: 320 },
      marketResult: "yes",
      fillsByOrderId: new Map(),
    });
    expect(plan.pnlByTradeId.get("t-small")).toBe(2);
    expect(plan.pnlByTradeId.get("t-big")).toBe(10);
  });

  it("skips trades whose stored pnl already matches the computed value", () => {
    const trade = baseTrade({
      yesContracts: 80,
      totalCost: 39.36,
      pnl: 40.64, // 80 - 39.36 = 40.64
    });
    const plan = buildTickerReconcilePlan({
      tickerTrades: [trade],
      settlement: null,
      marketResult: "yes",
      fillsByOrderId: new Map(),
    });
    expect(plan.pnlByTradeId.has("t1")).toBe(false);
  });
});

describe("fillOutcomeSide / fillIsBuy compat", () => {
  function makeFill(overrides: Record<string, unknown>): Fill {
    return {
      fill_id: "f",
      trade_id: "f",
      order_id: "o",
      ticker: "T",
      market_ticker: "T",
      count_fp: "1",
      yes_price_dollars: "0.6",
      no_price_dollars: "0.4",
      is_taker: true,
      fee_cost: "0",
      ...overrides,
    } as unknown as Fill;
  }

  // Per Kalshi v3.19 equivalence table:
  //   action | side | outcome_side | book_side
  //   buy    | yes  | yes          | bid
  //   sell   | no   | yes          | bid
  //   buy    | no   | no           | ask
  //   sell   | yes  | no           | ask

  it("classifies buy-yes (action=buy, side=yes)", () => {
    const fill = makeFill({
      action: "buy",
      side: "yes",
      outcome_side: "yes",
      book_side: "bid",
    });
    expect(fillOutcomeSide(fill)).toBe("yes");
    expect(fillIsBuy(fill)).toBe(true);
    expect(fillIsSell(fill)).toBe(false);
  });

  it("classifies sell-no (action=sell, side=no) — must NOT be confused with buy-yes despite shared book_side=bid", () => {
    const fill = makeFill({
      action: "sell",
      side: "no",
      outcome_side: "yes",
      book_side: "bid",
    });
    expect(fillOutcomeSide(fill)).toBe("no");
    expect(fillIsBuy(fill)).toBe(false);
    expect(fillIsSell(fill)).toBe(true);
  });

  it("classifies buy-no (action=buy, side=no) — must NOT be confused with sell-yes despite shared book_side=ask", () => {
    const fill = makeFill({
      action: "buy",
      side: "no",
      outcome_side: "no",
      book_side: "ask",
    });
    expect(fillOutcomeSide(fill)).toBe("no");
    expect(fillIsBuy(fill)).toBe(true);
    expect(fillIsSell(fill)).toBe(false);
  });

  it("classifies sell-yes (action=sell, side=yes)", () => {
    const fill = makeFill({
      action: "sell",
      side: "yes",
      outcome_side: "no",
      book_side: "ask",
    });
    expect(fillOutcomeSide(fill)).toBe("yes");
    expect(fillIsBuy(fill)).toBe(false);
    expect(fillIsSell(fill)).toBe(true);
  });

  it("falls back to book_side for outcome leg when legacy side is missing", () => {
    const fill = makeFill({
      action: "buy",
      book_side: "ask",
    });
    expect(fillOutcomeSide(fill)).toBe("no");
    expect(fillIsBuy(fill)).toBe(true);
  });

  it("throws when action is missing (no per-fill replacement on new API)", () => {
    const fill = makeFill({
      side: "yes",
      outcome_side: "yes",
      book_side: "bid",
    });
    expect(() => fillIsBuy(fill)).toThrow(/action/);
  });
});

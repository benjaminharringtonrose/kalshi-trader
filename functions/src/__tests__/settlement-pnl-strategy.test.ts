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
  it("uses Kalshi settlement when fill costs match Kalshi (Firestore cost drift)", () => {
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
    expect(plan.source).toBe("fills");
  });

  it("repairs bot row with ticker-bleed P&L using fills + market result", () => {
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
    expect(pnl!).toBeGreaterThan(-50);
    expect(pnl!).toBeLessThan(-44.5);
  });

  it("repairs bot row without Kalshi settlement via computed fallback", () => {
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

  it("includes external trades in Kalshi settlement allocation alongside bot trades", () => {
    const bot = baseTrade({
      id: "bot",
      totalCost: 20,
      yesContracts: 22,
      pnl: 0.5,
      yesOrderId: "ord-bot",
    });
    const ext = baseTrade({
      id: "ext",
      external: true,
      strategy: "kalshi-app",
      totalCost: 300,
      yesContracts: 310,
      pnl: 1.34,
      yesOrderId: "ord-ext",
    });
    const plan = buildTickerReconcilePlan({
      tickerTrades: [bot, ext],
      settlement: { pnl: 11.18, revenueDollars: 331.7, costDollars: 320 },
      marketResult: "yes",
      fillsByOrderId: new Map(),
    });

    const botPnl = plan.pnlByTradeId.get("bot");
    const extPnl = plan.pnlByTradeId.get("ext");
    expect(botPnl).toBeDefined();
    expect(extPnl).toBeDefined();
    expect(extPnl!).toBeGreaterThan(botPnl!);
    expect(Math.abs(botPnl! + extPnl! - 11.18)).toBeLessThan(0.02);
  });

  it("allocates Kalshi settlement to external-only ticker", () => {
    const ext = baseTrade({
      id: "ext",
      external: true,
      strategy: "kalshi-app",
      totalCost: 300,
      yesContracts: 310,
      pnl: 1.34,
    });
    const plan = buildTickerReconcilePlan({
      tickerTrades: [ext],
      settlement: { pnl: 10.05, revenueDollars: 310, costDollars: 299.95 },
      marketResult: "yes",
      fillsByOrderId: new Map(),
    });

    expect(plan.pnlByTradeId.get("ext")).toBe(10.05);
  });
});

describe("fillOutcomeSide / fillIsBuy compat", () => {
  it("reads outcome_side when present (new API)", () => {
    const fill = {
      fill_id: "f1",
      trade_id: "f1",
      order_id: "o1",
      ticker: "T",
      market_ticker: "T",
      outcome_side: "no",
      book_side: "ask",
      side: "yes",
      action: "buy",
      count_fp: "10",
      yes_price_dollars: "0.5",
      no_price_dollars: "0.5",
      is_taker: true,
      fee_cost: "0.01",
    } as unknown as Fill;

    expect(fillOutcomeSide(fill)).toBe("no");
    expect(fillIsBuy(fill)).toBe(false);
    expect(fillIsSell(fill)).toBe(true);
  });

  it("falls back to side/action when new fields absent (legacy API)", () => {
    const fill: Fill = {
      fill_id: "f2",
      trade_id: "f2",
      order_id: "o2",
      ticker: "T",
      market_ticker: "T",
      side: "yes",
      action: "buy",
      count_fp: "5",
      yes_price_dollars: "0.6",
      no_price_dollars: "0.4",
      is_taker: false,
      fee_cost: "0",
    };

    expect(fillOutcomeSide(fill)).toBe("yes");
    expect(fillIsBuy(fill)).toBe(true);
    expect(fillIsSell(fill)).toBe(false);
  });
});

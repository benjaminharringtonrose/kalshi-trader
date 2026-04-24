import { describe, expect, it } from "vitest";
import type { Fill } from "kalshi-typescript";
import {
  aggregateBuyFillsForOrder,
  collectKnownOrderIds,
  hasPlaceholderMarketTitle,
  isFingerprintDuplicate,
} from "../services/kalshi-external-trade-sync";
import type { TradeRecord } from "../types";

function fill(
  partial: Partial<Fill> & Pick<Fill, "order_id" | "side" | "action">,
): Fill {
  return {
    fill_id: "f1",
    trade_id: "f1",
    ticker: partial.ticker ?? "KXTEST-1",
    market_ticker: partial.market_ticker ?? "KXTEST-1",
    count_fp: partial.count_fp ?? "10.00",
    yes_price_dollars: partial.yes_price_dollars ?? "0.55",
    no_price_dollars: partial.no_price_dollars ?? "0.45",
    is_taker: true,
    fee_cost: partial.fee_cost ?? "0.05",
    created_time: partial.created_time ?? "2026-01-01T00:00:00.000Z",
    ...partial,
  } as Fill;
}

describe("aggregateBuyFillsForOrder", () => {
  it("aggregates yes buys for one order", () => {
    const agg = aggregateBuyFillsForOrder([
      fill({
        order_id: "o1",
        side: "yes",
        action: "buy",
        count_fp: "5.00",
        yes_price_dollars: "0.50",
        fee_cost: "0.02",
      }),
      fill({
        order_id: "o1",
        side: "yes",
        action: "buy",
        count_fp: "5.00",
        yes_price_dollars: "0.52",
        fee_cost: "0.02",
      }),
    ]);
    expect(agg).not.toBeNull();
    expect(agg!.side).toBe("yes");
    expect(agg!.contracts).toBe(10);
    expect(agg!.gross).toBeCloseTo(5 * 0.5 + 5 * 0.52, 5);
    expect(agg!.fees).toBeCloseTo(0.04, 5);
  });

  it("returns null when only sells", () => {
    expect(
      aggregateBuyFillsForOrder([
        fill({ order_id: "o1", side: "yes", action: "sell" }),
      ]),
    ).toBeNull();
  });
});

describe("hasPlaceholderMarketTitle", () => {
  it("detects TBD target text", () => {
    expect(
      hasPlaceholderMarketTitle("KXBTC-1", "Target Price: TBD — something"),
    ).toBe(true);
  });

  it("detects ticker-only title", () => {
    expect(hasPlaceholderMarketTitle("KXBTC-1", "KXBTC-1")).toBe(true);
  });

  it("accepts concrete strike title", () => {
    expect(
      hasPlaceholderMarketTitle(
        "KXBTC-1",
        "Above $98,500 / At or below $98,500",
      ),
    ).toBe(false);
  });
});

describe("collectKnownOrderIds", () => {
  it("trims order ids", () => {
    const trades: TradeRecord[] = [
      {
        id: "a",
        ticker: "t",
        title: "",
        yesOrderId: "  y1  ",
        noOrderId: "",
        yesPrice: 0.5,
        noPrice: 0,
        yesContracts: 1,
        noContracts: 0,
        totalCost: 1,
        totalFees: 0,
        edgePct: 0,
        status: "open",
        pnl: null,
        settledAt: null,
        marketCloseAt: null,
        createdAt: "",
      },
    ];
    const s = collectKnownOrderIds(trades);
    expect(s.has("y1")).toBe(true);
  });

  it("collects yes and no order ids", () => {
    const trades: TradeRecord[] = [
      {
        id: "a",
        ticker: "t",
        title: "",
        yesOrderId: "y1",
        noOrderId: "",
        yesPrice: 0.5,
        noPrice: 0,
        yesContracts: 1,
        noContracts: 0,
        totalCost: 1,
        totalFees: 0,
        edgePct: 0,
        status: "open",
        pnl: null,
        settledAt: null,
        marketCloseAt: null,
        createdAt: "",
      },
      {
        id: "b",
        ticker: "t2",
        title: "",
        yesOrderId: "",
        noOrderId: "n2",
        yesPrice: 0,
        noPrice: 0.4,
        yesContracts: 0,
        noContracts: 2,
        totalCost: 1,
        totalFees: 0,
        edgePct: 0,
        status: "open",
        pnl: null,
        settledAt: null,
        marketCloseAt: null,
        createdAt: "",
      },
    ];
    const s = collectKnownOrderIds(trades);
    expect(s.has("y1")).toBe(true);
    expect(s.has("n2")).toBe(true);
  });
});

describe("isFingerprintDuplicate", () => {
  it("returns true when settled trade matches ticker side size cost", () => {
    const trades: TradeRecord[] = [
      {
        id: "x",
        ticker: "KX-1",
        title: "",
        yesOrderId: "ord-1",
        noOrderId: "",
        yesPrice: 0.5,
        noPrice: 0,
        yesContracts: 10,
        noContracts: 0,
        totalCost: 5.25,
        totalFees: 0.25,
        edgePct: 0,
        status: "settled",
        pnl: 1,
        settledAt: "2026-01-02",
        marketCloseAt: null,
        createdAt: "",
      },
    ];
    expect(isFingerprintDuplicate(trades, "KX-1", "yes", 10, 5.25)).toBe(true);
  });

  it("returns true when order id missing on that side (legacy)", () => {
    const trades: TradeRecord[] = [
      {
        id: "x",
        ticker: "KX-1",
        title: "",
        yesOrderId: "",
        noOrderId: "",
        yesPrice: 0.5,
        noPrice: 0,
        yesContracts: 10,
        noContracts: 0,
        totalCost: 5.25,
        totalFees: 0,
        edgePct: 0,
        status: "open",
        pnl: null,
        settledAt: null,
        marketCloseAt: null,
        createdAt: "",
      },
    ];
    expect(isFingerprintDuplicate(trades, "KX-1", "yes", 10, 5.25)).toBe(true);
  });

  it("returns false when only another open trade with different cost", () => {
    const trades: TradeRecord[] = [
      {
        id: "x",
        ticker: "KX-1",
        title: "",
        yesOrderId: "a",
        noOrderId: "",
        yesPrice: 0.5,
        noPrice: 0,
        yesContracts: 10,
        noContracts: 0,
        totalCost: 9,
        totalFees: 0,
        edgePct: 0,
        status: "open",
        pnl: null,
        settledAt: null,
        marketCloseAt: null,
        createdAt: "",
      },
    ];
    expect(isFingerprintDuplicate(trades, "KX-1", "yes", 10, 5.25)).toBe(false);
  });
});

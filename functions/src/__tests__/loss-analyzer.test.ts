import { describe, expect, it } from "vitest";
import type { TradeRecord } from "../types";
import {
  analyzeLosses,
  isImplausiblePnl,
  pnlBounds,
} from "../services/loss-analyzer";

function baseTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: "t1",
    ticker: "KX-TEST",
    title: "",
    yesOrderId: "ord-1",
    noOrderId: "",
    yesPrice: 0.5,
    noPrice: 0,
    yesContracts: 10,
    noContracts: 0,
    totalCost: 5,
    totalFees: 0.1,
    edgePct: 0,
    status: "settled",
    pnl: -5,
    settledAt: "2026-01-01T00:00:00Z",
    marketCloseAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("pnlBounds", () => {
  it("computes max win and max loss for a yes-only trade", () => {
    expect(pnlBounds(baseTrade())).toEqual({ maxWin: 5, maxLoss: -5 });
  });
});

describe("isImplausiblePnl", () => {
  it("flags external-style corrupted loss", () => {
    const trade = baseTrade({ external: true, pnl: -5000, totalCost: 5 });
    expect(isImplausiblePnl(trade, trade.pnl!)).toBe(true);
  });

  it("accepts full loss", () => {
    const trade = baseTrade({ pnl: -5 });
    expect(isImplausiblePnl(trade, trade.pnl!)).toBe(false);
  });
});

describe("analyzeLosses", () => {
  it("detects duplicate order ids inflating losses", () => {
    const a = baseTrade({ id: "a", pnl: -5, yesOrderId: "dup" });
    const b = baseTrade({ id: "b", pnl: -5, yesOrderId: "dup" });
    const report = analyzeLosses([a, b]);
    expect(report.issueSummary.some((i) => i.kind === "duplicate_order_id")).toBe(
      true,
    );
    expect(report.totals.allLosses).toBe(-10);
    expect(report.totals.adjustedPnlExcludingHighIssues).toBeGreaterThan(-10);
  });

  it("detects implausible external loss", () => {
    const report = analyzeLosses([
      baseTrade({ external: true, pnl: -5000, totalCost: 5 }),
    ]);
    expect(
      report.issues.some((i) => i.kind === "external_corrupted_pnl"),
    ).toBe(true);
    expect(report.totals.adjustedPnlExcludingHighIssues).toBeGreaterThan(-5000);
  });

  it("flags ticker settlement divergence", () => {
    const report = analyzeLosses([baseTrade({ pnl: -5 })], {
      settlementByTicker: new Map([
        ["KX-TEST", { pnl: -5, revenueDollars: 0, costDollars: 5 }],
      ]),
    });
    expect(
      report.issues.some((i) => i.kind === "ticker_settlement_divergence"),
    ).toBe(false);

    const divergent = analyzeLosses(
      [
        baseTrade({ id: "a", pnl: -20 }),
        baseTrade({ id: "b", pnl: -10, yesOrderId: "ord-2" }),
      ],
      {
        settlementByTicker: new Map([
          ["KX-TEST", { pnl: -5, revenueDollars: 0, costDollars: 5 }],
        ]),
      },
    );
    expect(
      divergent.issues.some((i) => i.kind === "ticker_settlement_divergence"),
    ).toBe(true);
  });
});

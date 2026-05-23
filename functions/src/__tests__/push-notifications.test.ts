import { describe, expect, it } from "vitest";
import {
  buildTradeTakenPushContent,
  shouldSendTradeTakenPush,
} from "../services/push-notifications";
import type { TradeRecord } from "../types";

function baseTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: "t1",
    ticker: "KXSOL15M-26APR070845-45",
    title: "SOL 15m",
    yesOrderId: "y1",
    noOrderId: "",
    yesPrice: 0.42,
    noPrice: 0,
    yesContracts: 5,
    noContracts: 0,
    totalCost: 2.1,
    totalFees: 0.05,
    edgePct: 0.1,
    status: "open",
    pnl: null,
    settledAt: null,
    marketCloseAt: null,
    createdAt: "2026-04-07T12:00:00.000Z",
    ...overrides,
  };
}

describe("shouldSendTradeTakenPush", () => {
  it("allows live open bot entries", () => {
    expect(shouldSendTradeTakenPush(baseTrade())).toBe(true);
  });

  it("blocks paper trades", () => {
    expect(shouldSendTradeTakenPush(baseTrade({ paperTrade: true }))).toBe(false);
  });

  it("blocks hedges", () => {
    expect(
      shouldSendTradeTakenPush(baseTrade({ strategy: "hedge" })),
    ).toBe(false);
  });

  it("allows external imports while testing flag is on", () => {
    expect(shouldSendTradeTakenPush(baseTrade({ external: true }))).toBe(true);
  });

  it("blocks non-open trades", () => {
    expect(shouldSendTradeTakenPush(baseTrade({ status: "settled" }))).toBe(
      false,
    );
  });
});

describe("buildTradeTakenPushContent", () => {
  it("formats a live entry push", () => {
    expect(buildTradeTakenPushContent(baseTrade())).toEqual({
      title: "Trade taken",
      body: "SOL 8:45 — 5 YES @ $0.42",
    });
  });

  it("formats an external trade push", () => {
    expect(buildTradeTakenPushContent(baseTrade({ external: true }))).toEqual({
      title: "External trade",
      body: "SOL 8:45 — 5 YES @ $0.42",
    });
  });

  it("formats a top-up push", () => {
    expect(
      buildTradeTakenPushContent(
        baseTrade({ entryReason: "top-up: momentum continuation" }),
      ),
    ).toEqual({
      title: "Trade top-up",
      body: "Top-up: SOL 8:45 — 5 YES @ $0.42",
    });
  });
});

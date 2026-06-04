import { describe, expect, it } from "vitest";
import type { TradeRecord } from "../types";
import {
  isExternalTrade,
  isTrackedTrade,
  isArchivedTrade,
} from "../utils/trade-filters";

function baseTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: "t1",
    ticker: "KXBTC-TEST",
    title: "Test",
    yesOrderId: "y1",
    noOrderId: "",
    yesPrice: 0.5,
    noPrice: 0,
    yesContracts: 10,
    noContracts: 0,
    totalCost: 5,
    totalFees: 0.1,
    edgePct: 2,
    status: "settled",
    pnl: 1,
    settledAt: "2026-01-01T00:00:00Z",
    marketCloseAt: "2026-01-01T00:15:00Z",
    createdAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("isArchivedTrade", () => {
  it("treats only explicit true as archived", () => {
    expect(isArchivedTrade(baseTrade({ archived: true }))).toBe(true);
    expect(isArchivedTrade(baseTrade({ archived: false }))).toBe(false);
    expect(isArchivedTrade(baseTrade({ archived: undefined }))).toBe(false);
    expect(isTrackedTrade(baseTrade({ archived: true }))).toBe(false);
    expect(isTrackedTrade(baseTrade())).toBe(true);
  });
});

describe("isExternalTrade", () => {
  it("returns true when external is explicitly true", () => {
    expect(isExternalTrade(baseTrade({ external: true }))).toBe(true);
    expect(isExternalTrade(baseTrade({ external: false }))).toBe(false);
    expect(isExternalTrade(baseTrade({ external: undefined }))).toBe(false);
  });

  it("returns true for Kalshi app import strategy or entry reason", () => {
    expect(isExternalTrade(baseTrade({ strategy: "kalshi-app" }))).toBe(true);
    expect(
      isExternalTrade(
        baseTrade({
          entryReason: "Imported from Kalshi account fills",
        }),
      ),
    ).toBe(true);
    expect(
      isExternalTrade(
        baseTrade({
          entryReason: "foo | Imported from Kalshi account fills | bar",
        }),
      ),
    ).toBe(true);
  });

  it("returns false for bot trades", () => {
    expect(isExternalTrade(baseTrade())).toBe(false);
    expect(
      isExternalTrade(baseTrade({ strategy: "gru", entryReason: "edge" })),
    ).toBe(false);
  });
});

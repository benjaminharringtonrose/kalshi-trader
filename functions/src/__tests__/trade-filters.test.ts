import { describe, expect, it } from "vitest";
import type { TradeRecord } from "../types";
import { isExternalTrade } from "../utils/trade-filters";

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

describe("isExternalTrade", () => {
  it("returns true only when external is explicitly true", () => {
    expect(isExternalTrade(baseTrade({ external: true }))).toBe(true);
    expect(isExternalTrade(baseTrade())).toBe(false);
    expect(isExternalTrade(baseTrade({ external: false }))).toBe(false);
    expect(isExternalTrade(baseTrade({ external: undefined }))).toBe(false);
  });
});

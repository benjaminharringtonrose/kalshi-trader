import { describe, expect, test } from "vitest";
import type { TradeRecord } from "../types";
import {
  blockEntryWinLabel,
  isNearStrikeEntry,
  structuralEntryBlockRisk,
} from "../gru/training/labels";

function baseTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: "t1",
    ticker: "KXBTC-1",
    title: "test",
    yesOrderId: "y",
    noOrderId: "",
    yesPrice: 0.6,
    noPrice: 0,
    yesContracts: 10,
    noContracts: 0,
    totalCost: 6,
    totalFees: 0.1,
    edgePct: 5,
    status: "settled",
    pnl: 1,
    settledAt: "2026-01-01T00:00:00.000Z",
    marketCloseAt: "2026-01-01T00:15:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("gru-labels block_entry", () => {
  test("settlement loss is always block class", () => {
    expect(blockEntryWinLabel(baseTrade({ pnl: -5 }), -5)).toBe(0);
  });

  test("near-strike YES with high RSI is block class even when profitable", () => {
    const trade = baseTrade({
      pnl: 3,
      entrySpotVsStrikePct: 0.1,
      entryRsi: 72,
    });
    expect(isNearStrikeEntry(trade.entrySpotVsStrikePct, 0.25)).toBe(true);
    expect(structuralEntryBlockRisk(trade)).toBe(true);
    expect(blockEntryWinLabel(trade, 3)).toBe(0);
  });

  test("far from strike profitable trade stays win class", () => {
    const trade = baseTrade({
      pnl: 3,
      entrySpotVsStrikePct: 2,
      entryRsi: 72,
    });
    expect(blockEntryWinLabel(trade, 3)).toBe(1);
  });
});

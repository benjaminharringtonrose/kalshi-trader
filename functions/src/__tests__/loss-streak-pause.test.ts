import { describe, it, expect } from "vitest";
import { evaluateLossStreakPause } from "../bot/policy/loss-streak-pause";
import type { TradeRecord } from "../types";

function trade(partial: Partial<TradeRecord> & Pick<TradeRecord, "id">): TradeRecord {
  return {
    ticker: "T-1",
    title: "t",
    yesOrderId: "",
    noOrderId: "",
    yesPrice: 0,
    noPrice: 0,
    yesContracts: 0,
    noContracts: 0,
    totalCost: 10,
    totalFees: 0,
    edgePct: 0,
    status: "settled",
    pnl: -1,
    settledAt: "2026-04-16T12:00:00.000Z",
    marketCloseAt: null,
    createdAt: "2026-04-16T11:00:00.000Z",
    ...partial,
  };
}

describe("evaluateLossStreakPause", () => {
  const nowMs = Date.parse("2026-04-16T13:00:00.000Z");

  it("returns shouldPause when enough losses in window (live)", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "a",
        pnl: -2,
        settledAt: "2026-04-16T12:30:00.000Z",
        paperTrade: false,
      }),
      trade({
        id: "b",
        pnl: -1,
        settledAt: "2026-04-16T12:45:00.000Z",
        paperTrade: false,
      }),
      trade({
        id: "c",
        pnl: 5,
        settledAt: "2026-04-16T12:50:00.000Z",
        paperTrade: false,
      }),
    ];
    const r = evaluateLossStreakPause(trades, {
      nowMs,
      windowMs: 60 * 60_000,
      minLosses: 2,
      maxRollingLossAmount: 999,
      isPaperMode: false,
    });
    expect(r.lossCount).toBe(2);
    expect(r.shouldPause).toBe(true);
  });

  it("ignores trades outside rolling window", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "a",
        pnl: -1,
        settledAt: "2026-04-16T11:00:00.000Z",
        paperTrade: false,
      }),
      trade({
        id: "b",
        pnl: -1,
        settledAt: "2026-04-16T12:50:00.000Z",
        paperTrade: false,
      }),
    ];
    const r = evaluateLossStreakPause(trades, {
      nowMs,
      windowMs: 30 * 60_000,
      minLosses: 2,
      maxRollingLossAmount: 999,
      isPaperMode: false,
    });
    expect(r.lossCount).toBe(1);
    expect(r.shouldPause).toBe(false);
  });

  it("filters paper trades when live mode", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "a",
        pnl: -1,
        settledAt: "2026-04-16T12:50:00.000Z",
        paperTrade: true,
      }),
    ];
    const r = evaluateLossStreakPause(trades, {
      nowMs,
      windowMs: 60 * 60_000,
      minLosses: 1,
      maxRollingLossAmount: 999,
      isPaperMode: false,
    });
    expect(r.lossCount).toBe(0);
    expect(r.shouldPause).toBe(false);
  });

  it("treats missing paperTrade as live", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "a",
        pnl: -1,
        settledAt: "2026-04-16T12:50:00.000Z",
        paperTrade: undefined,
      }),
    ];
    const r = evaluateLossStreakPause(trades, {
      nowMs,
      windowMs: 60 * 60_000,
      minLosses: 1,
      maxRollingLossAmount: 999,
      isPaperMode: false,
    });
    expect(r.lossCount).toBe(1);
    expect(r.shouldPause).toBe(true);
  });

  it("uses createdAt when settledAt missing", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "a",
        pnl: -1,
        settledAt: null,
        createdAt: "2026-04-16T12:50:00.000Z",
        paperTrade: false,
      }),
    ];
    const r = evaluateLossStreakPause(trades, {
      nowMs,
      windowMs: 60 * 60_000,
      minLosses: 1,
      maxRollingLossAmount: 999,
      isPaperMode: false,
    });
    expect(r.lossCount).toBe(1);
  });

  it("triggers by rolling loss amount even when loss count is below threshold", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "a",
        pnl: -30,
        settledAt: "2026-04-16T12:50:00.000Z",
        paperTrade: false,
      }),
      trade({
        id: "b",
        pnl: -25,
        settledAt: "2026-04-16T12:55:00.000Z",
        paperTrade: false,
      }),
    ];
    const r = evaluateLossStreakPause(trades, {
      nowMs,
      windowMs: 60 * 60_000,
      minLosses: 3,
      maxRollingLossAmount: 50,
      isPaperMode: false,
    });
    expect(r.lossCount).toBe(2);
    expect(r.rollingLossAmount).toBe(55);
    expect(r.countTriggered).toBe(false);
    expect(r.amountTriggered).toBe(true);
    expect(r.shouldPause).toBe(true);
  });

  it("ignores losses settled at/before manual resume guard time", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "a",
        pnl: -30,
        settledAt: "2026-04-16T12:40:00.000Z",
        paperTrade: false,
      }),
      trade({
        id: "b",
        pnl: -25,
        settledAt: "2026-04-16T12:55:00.000Z",
        paperTrade: false,
      }),
    ];
    const r = evaluateLossStreakPause(trades, {
      nowMs,
      windowMs: 60 * 60_000,
      minLosses: 1,
      maxRollingLossAmount: 1,
      isPaperMode: false,
      settledAfterMs: Date.parse("2026-04-16T12:55:00.000Z"),
    });
    expect(r.lossCount).toBe(0);
    expect(r.rollingLossAmount).toBe(0);
    expect(r.shouldPause).toBe(false);
  });
});

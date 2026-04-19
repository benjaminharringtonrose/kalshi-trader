import { describe, expect, it } from "vitest";
import { riskContext, signalContext } from "../bot/activity-log";
import type { RiskManager } from "../bot/risk";
import type { Signal } from "../types";

describe("riskContext", () => {
  it("serializes risk status", () => {
    const risk = {
      getStatus: () => ({
        dailyNetRealizedPnl: -1,
        dailyLossUsed: 1,
        dailyLossLimit: 100,
        openPositions: 2,
        maxOpenPositions: 5,
        capitalDeployed: 30,
        totalCapitalLimit: 200,
        paperBalance: 9000,
        kalshiBalance: null,
      }),
    } as RiskManager;
    const ctx = riskContext(risk);
    expect(ctx.dailyLossUsed).toBe(1);
    expect(ctx.openPositions).toBe(2);
  });
});

describe("signalContext", () => {
  it("picks relevant signal fields", () => {
    const sig = {
      impliedYesAsk: 0.6,
      impliedNoAsk: 0.42,
      bestYesBidPrice: 0.58,
      bestNoBidPrice: 0.4,
      yesDepth: 10,
      noDepth: 12,
      volume: 100,
      suggestedPositionSize: 40,
      sizingStrength: 0.72,
      combinedSpreadAtEntry: 0.02,
      detectedAt: "t",
      totalCostPerContract: 1.02,
    } as Signal;
    const ctx = signalContext(sig);
    expect(ctx.impliedYesAsk).toBe(0.6);
    expect(ctx.suggestedPositionSize).toBe(40);
    expect(ctx.sizingStrength).toBe(0.72);
    expect(ctx.combinedSpreadAtEntry).toBe(0.02);
  });
});

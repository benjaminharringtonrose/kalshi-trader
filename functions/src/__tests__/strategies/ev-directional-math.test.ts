import { describe, expect, it } from "vitest";
import { config } from "../../config";
import type { PolymarketSnapshot } from "../../types";
import {
  combinedSpread,
  computeConvictionSize,
  currentEtHour,
  computeEvEdge,
  directionalLegSpread,
  lossCooldownBlocksSide,
  resolveMinStrikeDistancePct,
  resolvePositionSize,
  shouldDeferHighEdgeEarlyCycle,
  topUpBlockedBySpotVsStrike,
} from "../../bot/strategies/ev-directional";
import type { Market } from "kalshi-typescript";

const mc = (): typeof config.momentum => ({ ...config.momentum });

describe("resolveMinStrikeDistancePct", () => {
  it("uses fixed floor when auto is off", () => {
    const m = mc();
    m.minStrikeDistancePct = 0.15;
    m.autoStrikeDistance = false;
    const spot = {
      spotPrice: 100,
      atr: 5,
      spotMomentumPct: 0,
      rsi: 50,
      ema5: 1,
      ema9: 1,
      emaCrossUp: true,
      vwap: 100,
      volumeTrend: 1,
      volumeWeightedMomentumPct: 0,
      fetchedAt: Date.now(),
    };
    const r = resolveMinStrikeDistancePct(m, spot);
    expect(r.threshold).toBe(0.15);
    expect(r.atrPct).toBeNull();
  });

  it("uses max of floor and ATR-scaled distance when auto is on", () => {
    const m = mc();
    m.minStrikeDistancePct = 0.1;
    m.autoStrikeDistance = true;
    m.autoStrikeDistanceAtrMultiple = 1;
    const spot = {
      spotPrice: 100,
      atr: 0.5,
      spotMomentumPct: 0,
      rsi: 50,
      ema5: 1,
      ema9: 1,
      emaCrossUp: true,
      vwap: 100,
      volumeTrend: 1,
      volumeWeightedMomentumPct: 0,
      fetchedAt: Date.now(),
    };
    const r = resolveMinStrikeDistancePct(m, spot);
    expect(r.atrPct).toBeCloseTo(0.5, 6);
    expect(r.dynamicPct).toBeCloseTo(0.5, 6);
    expect(r.threshold).toBeCloseTo(0.5, 6);
  });

  it("falls back to floor when auto on but no ATR", () => {
    const m = mc();
    m.minStrikeDistancePct = 0.2;
    m.autoStrikeDistance = true;
    const r = resolveMinStrikeDistancePct(m, undefined);
    expect(r.threshold).toBe(0.2);
    expect(r.atrPct).toBeNull();
  });
});

describe("topUpBlockedBySpotVsStrike", () => {
  it("returns false when not top-up or min off", () => {
    expect(topUpBlockedBySpotVsStrike(false, "yes", undefined, 100, 0.2)).toBe(
      false,
    );
    expect(topUpBlockedBySpotVsStrike(true, "yes", undefined, 100, 0)).toBe(
      false,
    );
  });

  it("blocks YES top-up when spot not far enough above strike", () => {
    const spot = {
      spotPrice: 100,
      atr: 1,
      spotMomentumPct: 0,
      rsi: 50,
      ema5: 1,
      ema9: 1,
      emaCrossUp: true,
      vwap: 100,
      volumeTrend: 1,
      volumeWeightedMomentumPct: 0,
      fetchedAt: Date.now(),
    };
    expect(topUpBlockedBySpotVsStrike(true, "yes", spot, 100_000, 0.5)).toBe(
      true,
    );
  });
});

describe("lossCooldownBlocksSide", () => {
  it("blocks re-entry on same prefix and side after loss", () => {
    const now = Date.now();
    const trades = [
      {
        id: "1",
        ticker: "KXBTC15M-X",
        title: "",
        yesOrderId: "",
        noOrderId: "",
        yesPrice: 0.5,
        noPrice: 0,
        yesContracts: 10,
        noContracts: 0,
        totalFees: 0,
        totalCost: 5,
        edgePct: 0,
        status: "settled" as const,
        pnl: -5,
        settledAt: new Date(now - 1000).toISOString(),
        marketCloseAt: null,
        createdAt: "",
      },
    ];
    expect(lossCooldownBlocksSide(trades, "KXBTC15M-Y", "yes", 60_000)).toBe(
      true,
    );
  });
});

describe("shouldDeferHighEdgeEarlyCycle", () => {
  it("returns false when defer disabled", () => {
    const m = mc();
    m.highEdgeDeferEnabled = false;
    expect(
      shouldDeferHighEdgeEarlyCycle(m, {
        edgePct: 50,
        spreadVal: 0.1,
        historyLen: 2,
        openingSnipePath: false,
        market: { open_time: new Date().toISOString() } as Market,
        nowMs: Date.now(),
      }),
    ).toBe(false);
  });
});

describe("computeEvEdge", () => {
  it("returns finite edge for YES side", () => {
    const out = computeEvEdge(
      "yes",
      0.55,
      0.48,
      100,
      100,
      0.7,
      mc(),
      undefined,
      undefined,
    );
    expect(Number.isFinite(out.edgePct)).toBe(true);
    expect(out.adjustedProb).toBeGreaterThan(0);
    expect(out.adjustedProb).toBeLessThan(1);
  });

  it("applies polymarket mid delta when snapshot present", () => {
    const poly: PolymarketSnapshot = {
      impliedYesMid: 0.6,
      kalshiYesMid: 0.55,
      spreadKalshiMinusPoly: -0.05,
      matchedQuestion: "q",
      closeDeltaMs: 0,
      sourceBook: false,
      fetchedAt: Date.now(),
    };
    const a = computeEvEdge(
      "yes",
      0.55,
      0.48,
      100,
      100,
      0.5,
      mc(),
      undefined,
      poly,
    );
    expect(a.edgePct).not.toBeNaN();
  });
});

describe("computeConvictionSize", () => {
  it("clamps between min and max", () => {
    const s = computeConvictionSize(25, 3, 20, 80, undefined);
    expect(s).toBeGreaterThanOrEqual(20);
    expect(s).toBeLessThanOrEqual(80);
  });
});

describe("resolvePositionSize", () => {
  it("matches computeConvictionSize in edge mode", () => {
    const m = mc();
    m.positionSizingMode = "edge";
    const minEdge = m.minEdgePct;
    const edge = 25;
    const atr = 0.02;
    expect(
      resolvePositionSize(m, edge, 0.5, 0.1, 20, 80, atr),
    ).toBe(computeConvictionSize(edge, minEdge, 20, 80, atr));
  });

  it("trend_spread: tight spread and high strength yields larger size than wide spread", () => {
    const m = mc();
    m.positionSizingMode = "trend_spread";
    m.positionSizingTrendWeight = 0.5;
    m.maxSpread = 0.06;
    const tight = resolvePositionSize(m, 25, 1, 0.01, 20, 80, undefined);
    const wide = resolvePositionSize(m, 25, 1, 0.06, 20, 80, undefined);
    expect(tight).toBeGreaterThan(wide);
  });

  it("trend_spread: higher strength increases size when spread held fixed", () => {
    const m = mc();
    m.positionSizingMode = "trend_spread";
    m.positionSizingTrendWeight = 0.7;
    m.maxSpread = 0.1;
    const lowS = resolvePositionSize(m, 25, 0.2, 0.03, 10, 100, undefined);
    const highS = resolvePositionSize(m, 25, 0.95, 0.03, 10, 100, undefined);
    expect(highS).toBeGreaterThan(lowS);
  });

  it("trend_spread: uses positionSizingSpreadRef when maxSpread is 0", () => {
    const m = mc();
    m.positionSizingMode = "trend_spread";
    m.positionSizingTrendWeight = 0;
    m.maxSpread = 0;
    m.positionSizingSpreadRef = 0.15;
    const ref = resolvePositionSize(m, 25, 0, 0.05, 20, 80, undefined);
    m.positionSizingSpreadRef = 0.3;
    const widerRef = resolvePositionSize(m, 25, 0, 0.05, 20, 80, undefined);
    expect(ref).toBeLessThan(widerRef);
  });
});

describe("currentEtHour", () => {
  it("converts UTC timestamps into ET clock hour", () => {
    // 2026-01-15T22:30:00Z => 17:30 ET (standard time)
    const ms = Date.parse("2026-01-15T22:30:00.000Z");
    expect(currentEtHour(ms)).toBe(17);
  });
});

describe("spread helpers", () => {
  it("combinedSpread matches YES+NO asks minus 1", () => {
    expect(combinedSpread(0.58, 0.55)).toBeCloseTo(0.13, 5);
  });

  it("directionalLegSpread is ask minus bid on chosen side", () => {
    const ob = {
      bestYesBid: { price: 0.5, count: 10 },
      bestNoBid: { price: 0.42, count: 10 },
    };
    const iy = 1.0 - 0.42;
    const ino = 1.0 - 0.5;
    expect(directionalLegSpread("yes", ob as any, iy, ino)).toBeCloseTo(
      iy - 0.5,
      5,
    );
    expect(directionalLegSpread("no", ob as any, iy, ino)).toBeCloseTo(
      ino - 0.42,
      5,
    );
  });
});

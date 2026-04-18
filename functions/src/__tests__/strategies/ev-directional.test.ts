import { afterEach, describe, expect, it, vi } from "vitest";
import { applyRiskOverrides, resetConfigCacheForTests } from "../../config";
import { custom, mergeStrategyConfigsForTicker } from "../../strategies/ev-directional";
import type { StrategyContext } from "../../strategies/types";
import type { Market } from "kalshi-typescript";

function emptyCtx(): StrategyContext {
  return {
    candidates: [],
    openPositions: [],
    priceHistoryMap: new Map(),
    recentTrades: [],
    spotDataMap: new Map(),
    polymarketMap: new Map(),
    marketOverridesByPrefix: {},
    scanCount: 0,
    buyDeferrals: [],
  };
}

function buildBasicMarket(now: number): Market {
  return {
    ticker: "KXBTC15M-TEST",
    event_ticker: "KXBTC15M",
    market_type: "binary",
    open_time: new Date(now - 30 * 60_000).toISOString(),
    close_time: new Date(now + 10 * 60_000).toISOString(),
    yes_sub_title: "UP",
    no_sub_title: "DOWN",
    volume_fp: "100000",
    floor_strike: 100000,
  } as unknown as Market;
}

describe("mergeStrategyConfigsForTicker", () => {
  it("merges minLeg and entry implied-ask overrides for asset prefix", () => {
    resetConfigCacheForTests();
    const merged = mergeStrategyConfigsForTicker("KXBTC15M-TEST", {
      KXBTC: {
        minLegImpliedAsk: 0.72,
        minEntryImpliedAsk: 0.5,
        maxEntryImpliedAsk: 0.91,
      },
    });
    expect(merged.signalCfg.minLegImpliedAsk).toBe(0.72);
    expect(merged.momentumCfg.minEntryImpliedAsk).toBe(0.5);
    expect(merged.momentumCfg.maxEntryImpliedAsk).toBe(0.91);
  });
});

describe("custom strategy", () => {
  it("returns no signals with no candidates", () => {
    expect(custom.evaluate(emptyCtx())).toEqual([]);
  });

  it("defers entries during disabled ET hours", () => {
    vi.useFakeTimers();
    // 2026-01-15T22:05:00Z => 17:05 ET
    vi.setSystemTime(new Date("2026-01-15T22:05:00.000Z"));
    resetConfigCacheForTests();
    applyRiskOverrides({ disabledEntryHoursEt: [17] });

    const now = Date.now();
    const market = buildBasicMarket(now);

    const ctx: StrategyContext = {
      ...emptyCtx(),
      candidates: [
        {
          market,
          orderbook: {
            yesBids: [{ price: 0.5, count: 20 }],
            noBids: [{ price: 0.5, count: 20 }],
            bestYesBid: { price: 0.5, count: 20 },
            bestNoBid: { price: 0.5, count: 20 },
          },
        },
      ],
    };

    const out = custom.evaluate(ctx);
    expect(out).toHaveLength(0);
    expect(
      ctx.buyDeferrals.some((d) => d.reason.includes("entry hour disabled (ET)")),
    ).toBe(true);
  });

  it("does not block toggled ET hours when strict mode is enabled", () => {
    vi.useFakeTimers();
    // 2026-01-15T22:05:00Z => 17:05 ET
    vi.setSystemTime(new Date("2026-01-15T22:05:00.000Z"));
    resetConfigCacheForTests();
    applyRiskOverrides({
      disabledEntryHoursEt: [17],
      entryHoursStrictModeEnabled: true,
      entryHoursStrictMinStrikeDistancePct: 1.25,
    });

    const now = Date.now();
    const market = buildBasicMarket(now);
    const ctx: StrategyContext = {
      ...emptyCtx(),
      candidates: [
        {
          market,
          orderbook: {
            yesBids: [{ price: 0.5, count: 20 }],
            noBids: [{ price: 0.5, count: 20 }],
            bestYesBid: { price: 0.5, count: 20 },
            bestNoBid: { price: 0.5, count: 20 },
          },
        },
      ],
    };

    const out = custom.evaluate(ctx);
    expect(out).toHaveLength(0);
    expect(
      ctx.buyDeferrals.some((d) => d.reason.includes("entry hour disabled (ET)")),
    ).toBe(false);
  });

  it("applies strict strike-distance gate during toggled strict ET hours", () => {
    vi.useFakeTimers();
    // 2026-01-15T22:05:00Z => 17:05 ET
    vi.setSystemTime(new Date("2026-01-15T22:05:00.000Z"));
    resetConfigCacheForTests();
    applyRiskOverrides({
      disabledEntryHoursEt: [17],
      entryHoursStrictModeEnabled: true,
      entryHoursStrictMinStrikeDistancePct: 2,
      minStrikeDistancePct: 0.15,
    });

    const now = Date.now();
    const market = buildBasicMarket(now);
    const ctx: StrategyContext = {
      ...emptyCtx(),
      candidates: [
        {
          market,
          orderbook: {
            yesBids: [{ price: 0.4, count: 30 }],
            noBids: [{ price: 0.6, count: 30 }],
            bestYesBid: { price: 0.4, count: 30 },
            bestNoBid: { price: 0.6, count: 30 },
          },
        },
      ],
      priceHistoryMap: new Map([
        [
          market.ticker,
          [
            {
              bestYesBid: 0.4,
              bestNoBid: 0.6,
              impliedYesAsk: 0.4,
              impliedNoAsk: 0.6,
              timestamp: now - 15_000,
            },
          ],
        ],
      ]),
      spotDataMap: new Map([
        [
          "KXBTC",
          {
            spotPrice: 100500,
            atr: 40,
            spotMomentumPct: 0.15,
            rsi: 55,
            ema5: 100520,
            ema9: 100500,
            emaCrossUp: true,
            vwap: 100510,
            volumeTrend: 1.2,
            volumeWeightedMomentumPct: 0.16,
            fetchedAt: now,
          },
        ],
      ]),
    };

    const out = custom.evaluate(ctx);
    expect(out).toHaveLength(0);
    expect(
      ctx.buyDeferrals.some((d) => d.reason.includes("entry hour disabled (ET)")),
    ).toBe(false);
    const strikeGateDeferral = ctx.buyDeferrals.find((d) =>
      d.reason.includes("min strike distance not met"),
    );
    expect(strikeGateDeferral).toBeDefined();
    expect(strikeGateDeferral?.fields?.strictEntryHoursApplied).toBe(true);
    expect(strikeGateDeferral?.fields?.effectiveMinStrikeDistancePct).toBe(2);
  });
});

afterEach(() => {
  resetConfigCacheForTests();
  vi.useRealTimers();
});

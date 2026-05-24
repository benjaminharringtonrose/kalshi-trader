import { afterEach, describe, expect, it, vi } from "vitest";

const { mockWarn } = vi.hoisted(() => ({
  mockWarn: vi.fn(),
}));

vi.mock("../../utils/logger", () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: mockWarn,
    error: vi.fn(),
  }),
}));

import { applyRiskOverrides, resetConfigCacheForTests } from "../../config";
import { custom, mergeStrategyConfigsForTicker } from "../../bot/strategies/ev-directional";
import type { StrategyContext } from "../../bot/strategies/types";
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

function deferralMessages(): string[] {
  return mockWarn.mock.calls
    .map((c) => String(c[0] ?? ""))
    .filter((m) => m.includes("[BUY-DEFERRAL-REASON]"));
}

describe("mergeStrategyConfigsForTicker", () => {
  it("merges entry implied-ask overrides for asset prefix", () => {
    resetConfigCacheForTests();
    const merged = mergeStrategyConfigsForTicker("KXBTC15M-TEST", {
      KXBTC: {
        minEntryImpliedAsk: 0.5,
        maxEntryImpliedAsk: 0.91,
      },
    });
    expect(merged.momentumCfg.minEntryImpliedAsk).toBe(0.5);
    expect(merged.momentumCfg.maxEntryImpliedAsk).toBe(0.91);
  });

  it("merges volumeMinTrendForEntry for asset prefix", () => {
    resetConfigCacheForTests();
    const merged = mergeStrategyConfigsForTicker("KXBTC15M-TEST", {
      KXBTC: { volumeMinTrendForEntry: 0.35 },
    });
    expect(merged.momentumCfg.volumeMinTrendForEntry).toBe(0.35);
  });
});

describe("custom strategy", () => {
  it("returns no signals with no candidates", () => {
    mockWarn.mockClear();
    expect(custom.evaluate(emptyCtx())).toEqual([]);
  });

  it("defers entries during disabled ET hours", () => {
    mockWarn.mockClear();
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
      deferralMessages().some((m) => m.includes("entry hour disabled (ET)")),
    ).toBe(true);
  });

  it("does not block toggled ET hours when strict mode is enabled", () => {
    mockWarn.mockClear();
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
      deferralMessages().some((m) => m.includes("entry hour disabled (ET)")),
    ).toBe(false);
  });

  it("applies strict strike-distance gate during toggled strict ET hours", () => {
    mockWarn.mockClear();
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
      deferralMessages().some((m) => m.includes("entry hour disabled (ET)")),
    ).toBe(false);

    const strikeIdx = mockWarn.mock.calls.findIndex(
      (c) =>
        String(c[0]).includes("min strike distance not met") &&
        String(c[0]).includes("[BUY-DEFERRAL-REASON]"),
    );
    expect(strikeIdx).toBeGreaterThanOrEqual(0);
    const data = mockWarn.mock.calls[strikeIdx]![1] as Record<string, unknown>;
    expect(data.strictEntryHoursApplied).toBe(true);
    expect(data.effectiveMinStrikeDistancePct).toBe(2);
  });

  it("skips RSI exhaustion gate when rsiExhaustionGateEnabled is false", () => {
    mockWarn.mockClear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T15:00:00.000Z"));
    resetConfigCacheForTests();
    applyRiskOverrides({ rsiExhaustionGateEnabled: false });

    const now = Date.now();
    const market = buildBasicMarket(now);
    const ctx: StrategyContext = {
      ...emptyCtx(),
      candidates: [
        {
          market,
          orderbook: {
            yesBids: [{ price: 0.72, count: 30 }],
            noBids: [{ price: 0.25, count: 30 }],
            bestYesBid: { price: 0.72, count: 30 },
            bestNoBid: { price: 0.25, count: 30 },
          },
        },
      ],
      priceHistoryMap: new Map([
        [
          market.ticker,
          [
            {
              bestYesBid: 0.72,
              bestNoBid: 0.25,
              impliedYesAsk: 0.75,
              impliedNoAsk: 0.28,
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
            rsi: 85,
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

    custom.evaluate(ctx);
    expect(
      deferralMessages().some((m) => m.includes("RSI exhaustion")),
    ).toBe(false);
  });

  it("blocks opening path on RSI exhaustion when gate is enabled", () => {
    mockWarn.mockClear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T15:00:00.000Z"));
    resetConfigCacheForTests();
    applyRiskOverrides({ rsiExhaustionGateEnabled: true });

    const now = Date.now();
    const market = buildBasicMarket(now);
    const ctx: StrategyContext = {
      ...emptyCtx(),
      candidates: [
        {
          market,
          orderbook: {
            yesBids: [{ price: 0.72, count: 30 }],
            noBids: [{ price: 0.25, count: 30 }],
            bestYesBid: { price: 0.72, count: 30 },
            bestNoBid: { price: 0.25, count: 30 },
          },
        },
      ],
      priceHistoryMap: new Map([
        [
          market.ticker,
          [
            {
              bestYesBid: 0.72,
              bestNoBid: 0.25,
              impliedYesAsk: 0.75,
              impliedNoAsk: 0.28,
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
            rsi: 85,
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

    custom.evaluate(ctx);
    expect(
      deferralMessages().some((m) => m.includes("RSI exhaustion (YES side)")),
    ).toBe(true);
  });
});

afterEach(() => {
  resetConfigCacheForTests();
  vi.useRealTimers();
  mockWarn.mockClear();
});

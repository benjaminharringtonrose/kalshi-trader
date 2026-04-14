import { afterEach, describe, expect, it, vi } from "vitest";
import { applyRiskOverrides, resetConfigCacheForTests } from "../../config";
import { custom } from "../../strategies/ev-directional";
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
    const market = {
      ticker: "KXBTC15M-TEST",
      event_ticker: "KXBTC15M",
      market_type: "binary",
      open_time: new Date(now - 30 * 60_000).toISOString(),
      close_time: new Date(now + 10 * 60_000).toISOString(),
      yes_sub_title: "UP",
      no_sub_title: "DOWN",
      volume_fp: "100000",
    } as unknown as Market;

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
});

afterEach(() => {
  resetConfigCacheForTests();
  vi.useRealTimers();
});

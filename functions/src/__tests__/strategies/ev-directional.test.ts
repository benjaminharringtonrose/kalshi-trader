import { describe, expect, it } from "vitest";
import { custom } from "../../strategies/ev-directional";
import type { StrategyContext } from "../../strategies/types";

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
});

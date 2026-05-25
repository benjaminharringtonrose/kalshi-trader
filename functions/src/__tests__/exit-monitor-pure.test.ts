import { describe, expect, it } from "vitest";
import {
  impliedHeldLegStrictlyDecliningLastN,
  isWithinCloseDeadline,
  takerFee,
} from "../bot/trade/exit-monitor";
import { takerFeePerContract } from "../bot/strategies/types";
import type { PriceSnapshot } from "../types";

describe("takerFee matches strategies/types helper", () => {
  it("same formula at sample prices", () => {
    for (const p of [0.1, 0.5, 0.88]) {
      expect(takerFee(p)).toBe(takerFeePerContract(p));
    }
  });
});

describe("impliedHeldLegStrictlyDecliningLastN", () => {
  function snaps(ys: number[]): PriceSnapshot[] {
    return ys.map((impliedYesAsk) => ({
      bestYesBid: 0.4,
      bestNoBid: 0.4,
      impliedYesAsk,
      impliedNoAsk: 0.5,
      timestamp: 0,
    }));
  }

  it("returns false when not enough history", () => {
    expect(
      impliedHeldLegStrictlyDecliningLastN(snaps([0.6, 0.59]), "yes", 4),
    ).toBe(false);
  });

  it("detects strictly declining YES leg", () => {
    const h = snaps([0.6, 0.59, 0.58, 0.57]);
    expect(impliedHeldLegStrictlyDecliningLastN(h, "yes", 4)).toBe(true);
  });
});

describe("isWithinCloseDeadline", () => {
  it("false when deadline disabled or invalid close", () => {
    expect(isWithinCloseDeadline(null, 5)).toBe(false);
    expect(isWithinCloseDeadline("2026-01-01T00:00:00Z", 0)).toBe(false);
  });

  it("true when close is within window", () => {
    const close = new Date(Date.now() + 2 * 60_000).toISOString();
    expect(isWithinCloseDeadline(close, 5)).toBe(true);
  });
});

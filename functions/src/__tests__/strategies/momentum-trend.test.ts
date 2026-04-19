import { describe, expect, it } from "vitest";
import { impliedYesTrendStrength } from "../../bot/strategies/momentum-trend";
import type { PriceSnapshot } from "../../types";

function snap(impliedYesAsk: number): PriceSnapshot {
  return {
    bestYesBid: 0.49,
    bestNoBid: 0.49,
    impliedYesAsk,
    impliedNoAsk: 0.5,
    timestamp: Date.now(),
  };
}

describe("impliedYesTrendStrength", () => {
  it("returns null when history shorter than window", () => {
    expect(impliedYesTrendStrength([snap(0.5), snap(0.51)], 4, 0.001)).toBe(
      null,
    );
  });

  it("computes displacement and strengths over window", () => {
    const h: PriceSnapshot[] = [
      snap(0.5),
      snap(0.502),
      snap(0.504),
      snap(0.506),
    ];
    const t = impliedYesTrendStrength(h, 4, 0.001);
    expect(t).not.toBeNull();
    expect(t!.displacement).toBeCloseTo(0.006, 5);
    expect(t!.upStrength + t!.downStrength).toBeLessThanOrEqual(1);
  });
});

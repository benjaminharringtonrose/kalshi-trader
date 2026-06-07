import { describe, expect, it } from "vitest";
import { fpFnWeightedLoss } from "../gru/evaluation/loss-metrics";

describe("fpFnWeightedLoss fpWeight", () => {
  it("defaults fpWeight to 1 (backward compatible)", () => {
    const probs = [0.5, 0.9];
    const labels = [1, 0];
    const pnls = [10, -5];
    const threshold = 0.68;
    const base = fpFnWeightedLoss({
      probs,
      labels,
      pnls,
      threshold,
    });
    // FN missed win 10 + FP on loss 5
    expect(base).toBe(15);
    expect(
      fpFnWeightedLoss({
        probs,
        labels,
        pnls,
        threshold,
        fpWeight: 2,
      }),
    ).toBe(10 + 10);
  });

  it("scales only false-positive PnL cost", () => {
    const probs = [0.9, 0.9, 0.2];
    const labels = [1, 0, 1];
    const pnls = [8, -4, 12];
    const threshold = 0.68;
    const unweighted = fpFnWeightedLoss({
      probs,
      labels,
      pnls,
      threshold,
    });
    // FN: missed win 12, FP: -(-4)=4 -> 16
    expect(unweighted).toBeCloseTo(16, 5);
    const w2 = fpFnWeightedLoss({
      probs,
      labels,
      pnls,
      threshold,
      fpWeight: 2,
    });
    // 12 + 2*4 = 20
    expect(w2).toBeCloseTo(20, 5);
  });

  it("treats non-positive fpWeight as 1", () => {
    const probs = [0.9];
    const labels = [0];
    const pnls = [-3];
    const threshold = 0.68;
    expect(
      fpFnWeightedLoss({
        probs,
        labels,
        pnls,
        threshold,
        fpWeight: 0,
      }),
    ).toBe(3);
  });
});

import { describe, expect, it } from "vitest";
import {
  bestThresholdByTrustPnl,
  confidenceThresholdSweepGrid,
  isBetterLossObjectivePickBest,
  thresholdSweepFromArrays,
} from "../ml/loss-metrics";

describe("confidenceThresholdSweepGrid", () => {
  it("starts at 0.5 when lower bound is at or below 0.5", () => {
    expect(confidenceThresholdSweepGrid(0.45)).toEqual([
      0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95,
    ]);
  });

  it("snaps up so sweep begins at first 0.05 step covering lower bound", () => {
    expect(confidenceThresholdSweepGrid(0.73)).toEqual([
      0.75, 0.8, 0.85, 0.9, 0.95,
    ]);
  });

  it("returns only 0.95 when lower bound is above 0.95", () => {
    expect(confidenceThresholdSweepGrid(0.98)).toEqual([0.95]);
  });
});

describe("isBetterLossObjectivePickBest", () => {
  it("prefers higher valPrAucLoss", () => {
    expect(
      isBetterLossObjectivePickBest(
        { valPrAucLoss: 0.6, valFnPnlWeightedLoss: 10, valLoss: 1 },
        { valPrAucLoss: 0.5, valFnPnlWeightedLoss: 0, valLoss: 0 },
      ),
    ).toBe(true);
  });

  it("on PR tie prefers lower FN cost", () => {
    expect(
      isBetterLossObjectivePickBest(
        { valPrAucLoss: 0.5, valFnPnlWeightedLoss: 5, valLoss: 2 },
        { valPrAucLoss: 0.5, valFnPnlWeightedLoss: 8, valLoss: 0 },
      ),
    ).toBe(true);
  });

  it("on PR and FN tie prefers lower valLoss", () => {
    expect(
      isBetterLossObjectivePickBest(
        { valPrAucLoss: 0.5, valFnPnlWeightedLoss: 3, valLoss: 0.4 },
        { valPrAucLoss: 0.5, valFnPnlWeightedLoss: 3, valLoss: 0.5 },
      ),
    ).toBe(true);
  });
});

describe("thresholdSweepFromArrays + bestThresholdByTrustPnl", () => {
  it("picks threshold with highest summed PnL on accepted trades", () => {
    const probs = [0.55, 0.58, 0.62];
    const labels = [1, 0, 1];
    const pnls = [10, -5, 20];
    const rows = thresholdSweepFromArrays(probs, labels, pnls, [0.55, 0.6]);
    const best = bestThresholdByTrustPnl(rows);
    expect(best).not.toBeNull();
    expect(best!.threshold).toBe(0.55);
    expect(best!.trustPnl).toBe(25);
  });
});

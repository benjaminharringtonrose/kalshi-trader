import { describe, expect, it } from "vitest";
import {
  bestThresholdByTrustPnl,
  confidenceThresholdSweepGrid,
  isBetterLossObjectivePickBest,
  thresholdSweepFromArrays,
} from "../gru/evaluation/loss-metrics";

describe("confidenceThresholdSweepGrid", () => {
  it("returns fixed 0.05-spaced grid from 0.50 through 0.95", () => {
    expect(confidenceThresholdSweepGrid()).toEqual([
      0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95,
    ]);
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

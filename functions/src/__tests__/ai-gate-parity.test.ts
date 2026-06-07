import { describe, expect, it } from "vitest";
import {
  aiShadowWouldBlockEntry,
  analyticsWouldTakeFromProb,
  executorAiGateBlocksEntry,
  gateBlocksMatchesAnalyticsReject,
  inferWinLossLabelFromProb,
} from "../gru/evaluation/ai-gate";

describe("AI gate parity (executor vs analytics prob path)", () => {
  const threshold = 0.6;

  it("matches below threshold: block entry and analytics would not take", () => {
    const p = 0.55;
    expect(inferWinLossLabelFromProb(p, threshold)).toBe("loss");
    expect(
      executorAiGateBlocksEntry({
        blockPredictedLosses: true,
        predictionPresent: true,
        p,
        confidenceThreshold: threshold,
      }),
    ).toBe(true);
    expect(
      analyticsWouldTakeFromProb({ p, confidenceThreshold: threshold }),
    ).toBe(false);
    expect(
      gateBlocksMatchesAnalyticsReject({ p, confidenceThreshold: threshold }),
    ).toBe(true);
  });

  it("matches at/above threshold: no block, analytics takes", () => {
    const p = 0.6;
    expect(
      executorAiGateBlocksEntry({
        blockPredictedLosses: true,
        predictionPresent: true,
        p,
        confidenceThreshold: threshold,
      }),
    ).toBe(false);
    expect(
      analyticsWouldTakeFromProb({ p, confidenceThreshold: threshold }),
    ).toBe(true);
  });

  it("low prob blocks when gate on (no out-of-band escape)", () => {
    const p = 0.2;
    expect(
      executorAiGateBlocksEntry({
        blockPredictedLosses: true,
        predictionPresent: true,
        p,
        confidenceThreshold: threshold,
      }),
    ).toBe(true);
    expect(
      analyticsWouldTakeFromProb({ p, confidenceThreshold: threshold }),
    ).toBe(false);
    expect(
      gateBlocksMatchesAnalyticsReject({ p, confidenceThreshold: threshold }),
    ).toBe(true);
  });

  it("high prob passes gate and analytics", () => {
    const p = 0.95;
    expect(
      executorAiGateBlocksEntry({
        blockPredictedLosses: true,
        predictionPresent: true,
        p,
        confidenceThreshold: threshold,
      }),
    ).toBe(false);
    expect(
      analyticsWouldTakeFromProb({ p, confidenceThreshold: threshold }),
    ).toBe(true);
  });

  it("disabled AI or missing prediction never blocks", () => {
    const p = 0.55;
    expect(
      executorAiGateBlocksEntry({
        blockPredictedLosses: false,
        predictionPresent: true,
        p,
        confidenceThreshold: threshold,
      }),
    ).toBe(false);
    expect(
      executorAiGateBlocksEntry({
        blockPredictedLosses: true,
        predictionPresent: false,
        p,
        confidenceThreshold: threshold,
      }),
    ).toBe(false);
  });

  it("shadow logging flags predicted loss when blocking is off", () => {
    const p = 0.55;
    expect(
      aiShadowWouldBlockEntry({
        shadowGateLoggingEnabled: true,
        blockPredictedLosses: false,
        predictionPresent: true,
        p,
        confidenceThreshold: threshold,
      }),
    ).toBe(true);
    expect(
      aiShadowWouldBlockEntry({
        shadowGateLoggingEnabled: true,
        blockPredictedLosses: true,
        predictionPresent: true,
        p,
        confidenceThreshold: threshold,
      }),
    ).toBe(false);
    expect(
      aiShadowWouldBlockEntry({
        shadowGateLoggingEnabled: false,
        blockPredictedLosses: false,
        predictionPresent: true,
        p,
        confidenceThreshold: threshold,
      }),
    ).toBe(false);
  });
});

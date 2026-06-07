/**
 * Pure helpers mirroring live executor AI gate vs analytics "would take" logic
 * (probability path, no stored `aiPredLabel`).
 */

export function inferWinLossLabelFromProb(
  p: number,
  confidenceThreshold: number,
): "win" | "loss" {
  return p >= confidenceThreshold ? "win" : "loss";
}

/** True when the bot would skip the entry solely because of the AI gate (predicted loss). */
export function executorAiGateBlocksEntry(args: {
  blockPredictedLosses: boolean;
  predictionPresent: boolean;
  p: number;
  confidenceThreshold: number;
}): boolean {
  const { blockPredictedLosses, predictionPresent, p, confidenceThreshold } = args;
  if (!blockPredictedLosses || !predictionPresent) return false;
  return inferWinLossLabelFromProb(p, confidenceThreshold) !== "win";
}

/**
 * When live blocking is off, record whether a predicted loss would have blocked entry.
 */
export function aiShadowWouldBlockEntry(args: {
  shadowGateLoggingEnabled: boolean;
  blockPredictedLosses: boolean;
  predictionPresent: boolean;
  p: number;
  confidenceThreshold: number;
}): boolean {
  const {
    shadowGateLoggingEnabled,
    blockPredictedLosses,
    predictionPresent,
    p,
    confidenceThreshold,
  } = args;
  if (!shadowGateLoggingEnabled || blockPredictedLosses || !predictionPresent) {
    return false;
  }
  return executorAiGateBlocksEntry({
    blockPredictedLosses: true,
    predictionPresent,
    p,
    confidenceThreshold,
  });
}

/**
 * Same as dashboard `aiWouldTakeTrade` when `aiPredLabel` is absent (prob-only path).
 */
export function analyticsWouldTakeFromProb(args: {
  p: number;
  confidenceThreshold: number;
}): boolean {
  return args.p >= args.confidenceThreshold;
}

export function gateBlocksMatchesAnalyticsReject(args: {
  p: number;
  confidenceThreshold: number;
}): boolean {
  const take = analyticsWouldTakeFromProb(args);
  const block = executorAiGateBlocksEntry({
    blockPredictedLosses: true,
    predictionPresent: true,
    p: args.p,
    confidenceThreshold: args.confidenceThreshold,
  });
  return block === !take;
}

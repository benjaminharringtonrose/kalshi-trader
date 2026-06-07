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
  blockInBandLosses: boolean;
  predictionPresent: boolean;
  p: number;
  confidenceThreshold: number;
}): boolean {
  const { blockInBandLosses, predictionPresent, p, confidenceThreshold } = args;
  if (!blockInBandLosses || !predictionPresent) return false;
  return inferWinLossLabelFromProb(p, confidenceThreshold) !== "win";
}

/**
 * When live blocking is off, record whether a predicted loss would have blocked entry.
 */
export function aiShadowWouldBlockEntry(args: {
  shadowGateLoggingEnabled: boolean;
  blockInBandLosses: boolean;
  predictionPresent: boolean;
  p: number;
  confidenceThreshold: number;
}): boolean {
  const {
    shadowGateLoggingEnabled,
    blockInBandLosses,
    predictionPresent,
    p,
    confidenceThreshold,
  } = args;
  if (!shadowGateLoggingEnabled || blockInBandLosses || !predictionPresent) {
    return false;
  }
  return executorAiGateBlocksEntry({
    blockInBandLosses: true,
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
    blockInBandLosses: true,
    predictionPresent: true,
    p: args.p,
    confidenceThreshold: args.confidenceThreshold,
  });
  return block === !take;
}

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

/** True when stored entry probability is inside the live gate band [lower, upper]. */
export function isProbInAiGateBand(
  p: number | null | undefined,
  lowerBound: number,
  upperBound: number,
): boolean {
  return (
    p != null && Number.isFinite(p) && p >= lowerBound && p <= upperBound
  );
}

export function isTradeInAiGateBand(
  trade: { aiPredWinProb?: number | null },
  lowerBound: number,
  upperBound: number,
): boolean {
  return isProbInAiGateBand(trade.aiPredWinProb, lowerBound, upperBound);
}

/** True when the bot would skip the entry solely because of the AI gate (in-band + predicted loss). */
export function executorAiGateBlocksEntry(args: {
  blockInBandLosses: boolean;
  predictionPresent: boolean;
  p: number;
  lowerBound: number;
  upperBound: number;
  confidenceThreshold: number;
}): boolean {
  const {
    blockInBandLosses,
    predictionPresent,
    p,
    lowerBound,
    upperBound,
    confidenceThreshold,
  } = args;
  if (!blockInBandLosses || !predictionPresent) return false;
  const inBand = p >= lowerBound && p <= upperBound;
  if (!inBand) return false;
  return inferWinLossLabelFromProb(p, confidenceThreshold) !== "win";
}

/**
 * When live blocking is off, record whether an in-band predicted loss would have blocked entry.
 */
export function aiShadowWouldBlockEntry(args: {
  shadowGateLoggingEnabled: boolean;
  blockInBandLosses: boolean;
  predictionPresent: boolean;
  p: number;
  lowerBound: number;
  upperBound: number;
  confidenceThreshold: number;
}): boolean {
  const {
    shadowGateLoggingEnabled,
    blockInBandLosses,
    predictionPresent,
    p,
    lowerBound,
    upperBound,
    confidenceThreshold,
  } = args;
  if (!shadowGateLoggingEnabled || blockInBandLosses || !predictionPresent) {
    return false;
  }
  return executorAiGateBlocksEntry({
    blockInBandLosses: true,
    predictionPresent,
    p,
    lowerBound,
    upperBound,
    confidenceThreshold,
  });
}

/**
 * Same as dashboard `aiWouldTakeTrade` when `aiPredLabel` is absent (prob-only path).
 */
export function analyticsWouldTakeFromProb(args: {
  p: number;
  lowerBound: number;
  upperBound: number;
  confidenceThreshold: number;
}): boolean {
  const { p, lowerBound, upperBound, confidenceThreshold } = args;
  const inRange = p >= lowerBound && p <= upperBound;
  if (!inRange) return true;
  return p >= confidenceThreshold;
}

export function gateBlocksMatchesAnalyticsReject(args: {
  p: number;
  lowerBound: number;
  upperBound: number;
  confidenceThreshold: number;
}): boolean {
  const take = analyticsWouldTakeFromProb(args);
  const block = executorAiGateBlocksEntry({
    blockInBandLosses: true,
    predictionPresent: true,
    p: args.p,
    lowerBound: args.lowerBound,
    upperBound: args.upperBound,
    confidenceThreshold: args.confidenceThreshold,
  });
  return block === !take;
}

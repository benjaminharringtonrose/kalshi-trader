/** Matches backend / analytics default when runtime config is unavailable. */
export const DEFAULT_AI_PRED_WIN_THRESHOLD = 0.68;

export type AiPredWinInput = {
  aiPredWinProb?: number | null;
  aiPredLabel?: "win" | "loss";
};

/**
 * Whether the model predicted win at entry.
 * Uses stored `aiPredLabel` when present (entry-time decision), else probability vs threshold.
 */
export function aiPredWinAtThreshold(
  trade: AiPredWinInput,
  threshold: number = DEFAULT_AI_PRED_WIN_THRESHOLD,
  options?: { ignoreStoredLabel?: boolean },
): boolean {
  if (!options?.ignoreStoredLabel) {
    if (trade.aiPredLabel === "win") return true;
    if (trade.aiPredLabel === "loss") return false;
  }
  const p = trade.aiPredWinProb;
  if (p == null || !Number.isFinite(p)) return false;
  return p >= threshold;
}

export function aiPredLossAtThreshold(
  trade: AiPredWinInput,
  threshold: number = DEFAULT_AI_PRED_WIN_THRESHOLD,
  options?: { ignoreStoredLabel?: boolean },
): boolean {
  if (
    trade.aiPredLabel == null &&
    (trade.aiPredWinProb == null || !Number.isFinite(trade.aiPredWinProb))
  ) {
    return false;
  }
  return !aiPredWinAtThreshold(trade, threshold, options);
}

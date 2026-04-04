import type { PriceSnapshot } from "../types";

export function impliedYesTrendStrength(
  history: PriceSnapshot[],
  windowSize: number,
  minMove: number,
): { upStrength: number; downStrength: number } | null {
  if (history.length < windowSize) return null;
  const recent = history.slice(-windowSize);
  let yesUpCount = 0;
  let yesDownCount = 0;

  for (let i = 1; i < recent.length; i++) {
    const diff = recent[i]!.impliedYesAsk - recent[i - 1]!.impliedYesAsk;
    if (diff > minMove) yesUpCount++;
    else if (diff < -minMove) yesDownCount++;
  }

  const steps = recent.length - 1;
  if (steps <= 0) return null;
  return {
    upStrength: yesUpCount / steps,
    downStrength: yesDownCount / steps,
  };
}

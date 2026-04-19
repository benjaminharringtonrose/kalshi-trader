import type { PriceSnapshot } from "../../types";

export interface TrendResult {
  upStrength: number;
  downStrength: number;
  /** Net displacement: positive = YES price rose, negative = fell. */
  displacement: number;
  /** Average absolute step size across the window. */
  avgStepMagnitude: number;
}

export function impliedYesTrendStrength(
  history: PriceSnapshot[],
  windowSize: number,
  minMove: number,
): TrendResult | null {
  if (history.length < windowSize) return null;
  const recent = history.slice(-windowSize);
  let yesUpCount = 0;
  let yesDownCount = 0;
  let totalAbsMoves = 0;

  for (let i = 1; i < recent.length; i++) {
    const diff = recent[i]!.impliedYesAsk - recent[i - 1]!.impliedYesAsk;
    totalAbsMoves += Math.abs(diff);
    if (diff > minMove) yesUpCount++;
    else if (diff < -minMove) yesDownCount++;
  }

  const steps = recent.length - 1;
  if (steps <= 0) return null;

  const displacement =
    recent[recent.length - 1]!.impliedYesAsk - recent[0]!.impliedYesAsk;

  return {
    upStrength: yesUpCount / steps,
    downStrength: yesDownCount / steps,
    displacement,
    avgStepMagnitude: totalAbsMoves / steps,
  };
}

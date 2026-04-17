import type { TradeRecord } from "./types";

export type LossStreakEvalOptions = {
  nowMs: number;
  windowMs: number;
  minLosses: number;
  isPaperMode: boolean;
};

/**
 * Count settled trades with negative P&L whose settlement time falls in the rolling window.
 * `paperTrade` must match `isPaperMode` (missing `paperTrade` is treated as live).
 */
export function evaluateLossStreakPause(
  trades: TradeRecord[],
  opts: LossStreakEvalOptions,
): { lossCount: number; shouldPause: boolean; sampleTickers: string[] } {
  const { nowMs, windowMs, minLosses, isPaperMode } = opts;
  const windowStart = nowMs - windowMs;

  const losingInWindow: TradeRecord[] = [];

  for (const t of trades) {
    if (t.status !== "settled" || t.pnl === null || t.pnl >= 0) continue;

    const isPaper = t.paperTrade === true;
    if (isPaperMode !== isPaper) continue;

    const ts = settlementTimeMs(t);
    if (ts === null || ts < windowStart || ts > nowMs) continue;

    losingInWindow.push(t);
  }

  const lossCount = losingInWindow.length;
  const shouldPause = lossCount >= minLosses && minLosses >= 1;
  const sampleTickers = losingInWindow
    .slice(-5)
    .map((t) => t.ticker)
    .filter(Boolean);

  return { lossCount, shouldPause, sampleTickers };
}

function settlementTimeMs(t: TradeRecord): number | null {
  if (t.settledAt) {
    const ms = Date.parse(t.settledAt);
    if (Number.isFinite(ms)) return ms;
  }
  const created = Date.parse(t.createdAt);
  return Number.isFinite(created) ? created : null;
}

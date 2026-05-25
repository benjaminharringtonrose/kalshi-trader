import type { TradeRecord } from "../../types";

export type LossStreakEvalOptions = {
  nowMs: number;
  windowMs: number;
  minLosses: number;
  maxRollingLossAmount: number;
  isPaperMode: boolean;
  /**
   * Optional manual-resume guard: ignore losses settled at/before this timestamp.
   * This prevents immediate re-pause from the same historical loss window.
   */
  settledAfterMs?: number;
};

/**
 * Count settled trades with negative P&L whose settlement time falls in the rolling window.
 * `paperTrade` must match `isPaperMode` (missing `paperTrade` is treated as live).
 */
export function evaluateLossStreakPause(
  trades: TradeRecord[],
  opts: LossStreakEvalOptions,
): {
  lossCount: number;
  rollingLossAmount: number;
  countTriggered: boolean;
  amountTriggered: boolean;
  shouldPause: boolean;
  sampleTickers: string[];
} {
  const {
    nowMs,
    windowMs,
    minLosses,
    maxRollingLossAmount,
    isPaperMode,
    settledAfterMs,
  } = opts;
  const windowStart = nowMs - windowMs;

  const losingInWindow: TradeRecord[] = [];
  let rollingLossAmount = 0;

  for (const t of trades) {
    if (t.status !== "settled" || t.pnl === null || t.pnl >= 0) continue;

    const isPaper = t.paperTrade === true;
    if (isPaperMode !== isPaper) continue;

    const ts = settlementTimeMs(t);
    if (ts === null || ts < windowStart || ts > nowMs) continue;
    if (settledAfterMs !== undefined && ts <= settledAfterMs) continue;

    losingInWindow.push(t);
    rollingLossAmount += Math.abs(t.pnl);
  }

  const lossCount = losingInWindow.length;
  const roundedLossAmount = Math.round(rollingLossAmount * 100) / 100;
  const countTriggered = minLosses >= 1 && lossCount >= minLosses;
  const amountTriggered =
    maxRollingLossAmount > 0 && roundedLossAmount >= maxRollingLossAmount;
  const shouldPause = countTriggered || amountTriggered;
  const sampleTickers = losingInWindow
    .slice(-5)
    .map((t) => t.ticker)
    .filter(Boolean);

  return {
    lossCount,
    rollingLossAmount: roundedLossAmount,
    countTriggered,
    amountTriggered,
    shouldPause,
    sampleTickers,
  };
}

function settlementTimeMs(t: TradeRecord): number | null {
  if (t.settledAt) {
    const ms = Date.parse(t.settledAt);
    if (Number.isFinite(ms)) return ms;
  }
  const created = Date.parse(t.createdAt);
  return Number.isFinite(created) ? created : null;
}

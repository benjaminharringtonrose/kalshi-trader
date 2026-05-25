/**
 * Lower bound for loading `trades` during a trading cycle: min(UTC midnight today,
 * now − max(loss streak window, loss cooldown)) so we keep today's settled rows for
 * P&L and still cover rolling windows that cross UTC midnight.
 */
export function computeTradesLowerBoundIso(
  nowMs: number,
  lossStreakWindowMs: number,
  lossCooldownMs: number,
): string {
  const d = new Date(nowMs);
  const utcDayStartMs = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
  );
  const windowMs = Math.max(lossStreakWindowMs, lossCooldownMs, 0);
  const windowStartMs = nowMs - windowMs;
  const sinceMs = Math.min(utcDayStartMs, windowStartMs);
  return new Date(sinceMs).toISOString();
}

import type { TradeRecord } from "../types";

/** YYYY-MM-DD in UTC for `iso` (default: now). */
export function utcDayPrefix(iso = new Date().toISOString()): string {
  return iso.slice(0, 10);
}

/** Sum `pnl` for trades settled on `dayYmd` (UTC), matching the P&L chart. */
export function sumSettledPnlForUtcDay(
  trades: TradeRecord[],
  dayYmd = utcDayPrefix(),
): number {
  let s = 0;
  for (const t of trades) {
    if (t.status !== "settled" || t.pnl === null || !t.settledAt) continue;
    if (t.settledAt.slice(0, 10) !== dayYmd) continue;
    s += t.pnl;
  }
  return Math.round(s * 100) / 100;
}

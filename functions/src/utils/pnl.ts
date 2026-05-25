import type { TradeRecord } from "../types";
import { isExternalTrade } from "./trade-filters";

/** US Eastern — daily risk / "net today" use this calendar (handles DST). */
export const ET_TIMEZONE = "America/New_York";

const ymdFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: ET_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** YYYY-MM-DD in Eastern for the given instant. */
export function ymdInEastern(isoOrMs: string | number | Date): string {
  const d = typeof isoOrMs === "string" ? new Date(isoOrMs) : new Date(isoOrMs);
  return ymdFormatter.format(d);
}

/** YYYY-MM-DD for "today" in Eastern (risk reset at midnight ET). */
export function etDayPrefix(now: Date = new Date()): string {
  return ymdFormatter.format(now);
}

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

/**
 * Sum `pnl` for trades whose `settledAt` falls on `dayYmd` in Eastern time.
 *
 * Pass `excludeExternal: true` (used by the bot's daily-loss / pause logic)
 * to keep Kalshi-app imports out of the bot's risk metric. Defaults to
 * including all trades to preserve backwards-compatible totals for the UI.
 */
export function sumSettledPnlForEtDay(
  trades: TradeRecord[],
  dayYmd = etDayPrefix(),
  opts: { excludeExternal?: boolean } = {},
): number {
  let s = 0;
  for (const t of trades) {
    if (t.status !== "settled" || t.pnl === null || !t.settledAt) continue;
    if (ymdInEastern(t.settledAt) !== dayYmd) continue;
    if (opts.excludeExternal && isExternalTrade(t)) continue;
    s += t.pnl;
  }
  return Math.round(s * 100) / 100;
}

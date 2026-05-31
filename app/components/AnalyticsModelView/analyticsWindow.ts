import type { TradeRecord } from "../../utils/types";

/** Rolling entry window — keep aligned with `ASSET_PREFIX_ROLLING_DAYS` in cli-trade-analysis. */
export const ANALYTICS_ROLLING_DAYS = 14;

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

export type AnalyticsWindow = "allTime" | "last24h" | "last7d" | "last14";

export const ANALYTICS_WINDOW_OPTIONS: {
  key: AnalyticsWindow;
  label: string;
}[] = [
  { key: "allTime", label: "All time" },
  { key: "last24h", label: "Last 24 hours" },
  { key: "last7d", label: "Last 7 days" },
  { key: "last14", label: "Last 14 days" },
];

function windowLookbackMs(window: Exclude<AnalyticsWindow, "allTime">): number {
  switch (window) {
    case "last24h":
      return 24 * MS_PER_HOUR;
    case "last7d":
      return 7 * MS_PER_DAY;
    case "last14":
      return ANALYTICS_ROLLING_DAYS * MS_PER_DAY;
  }
}

export function getAnalyticsWindowCutoffMs(
  window: AnalyticsWindow,
  asOfMs: number = Date.now(),
): number | null {
  if (window === "allTime") return null;
  return asOfMs - windowLookbackMs(window);
}

export function filterTradesByAnalyticsWindow(
  trades: TradeRecord[],
  window: AnalyticsWindow,
  asOfMs: number = Date.now(),
): TradeRecord[] {
  const cutoff = getAnalyticsWindowCutoffMs(window, asOfMs);
  if (cutoff === null) return trades;
  return trades.filter((t) => {
    const ms = new Date(t.createdAt).getTime();
    return Number.isFinite(ms) && ms >= cutoff;
  });
}

export interface AnalyticsWindowMeta {
  entryCreatedAtGte: string;
  asOf: string;
  settledTradesInWindow: number;
}

/** Meta line for rolling windows (entry cutoff + settled count in filtered trades). */
export function analyticsWindowMetaFromTrades(
  trades: TradeRecord[],
  window: AnalyticsWindow,
  asOfMs: number = Date.now(),
): AnalyticsWindowMeta | null {
  const cutoff = getAnalyticsWindowCutoffMs(window, asOfMs);
  if (cutoff === null) return null;
  const settledTradesInWindow = trades.filter(
    (t) => t.status === "settled" && t.pnl !== null,
  ).length;
  return {
    entryCreatedAtGte: new Date(cutoff).toISOString(),
    asOf: new Date(asOfMs).toISOString(),
    settledTradesInWindow,
  };
}

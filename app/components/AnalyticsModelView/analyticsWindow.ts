import type { TradeRecord } from "../../utils/types";

/** Rolling entry window — keep aligned with `ASSET_PREFIX_ROLLING_DAYS` in cli-trade-analysis. */
export const ANALYTICS_ROLLING_DAYS = 14;

const MS_PER_DAY = 86_400_000;

export type AnalyticsWindow = "allTime" | "last14";

export function filterTradesByAnalyticsWindow(
  trades: TradeRecord[],
  window: AnalyticsWindow,
  asOfMs: number = Date.now(),
): TradeRecord[] {
  if (window === "allTime") return trades;
  const cutoff = asOfMs - ANALYTICS_ROLLING_DAYS * MS_PER_DAY;
  return trades.filter((t) => {
    const ms = new Date(t.createdAt).getTime();
    return Number.isFinite(ms) && ms >= cutoff;
  });
}

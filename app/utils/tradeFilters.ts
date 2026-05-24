import type { TradeRecord } from "./types";

/** Synced from `functions/src/services/kalshi-external-trade-sync.ts`. */
export const KALSHI_APP_IMPORT_STRATEGY = "kalshi-app";
export const KALSHI_APP_IMPORT_ENTRY_REASON = "Imported from Kalshi account fills";

export function isExternalTrade(trade: TradeRecord): boolean {
  if (trade.external === true) return true;
  if ((trade.strategy ?? "").trim() === KALSHI_APP_IMPORT_STRATEGY) return true;
  const reason = (trade.entryReason ?? "").toLowerCase();
  if (reason.includes(KALSHI_APP_IMPORT_ENTRY_REASON.toLowerCase())) return true;
  return false;
}

/** Kalshi app / portfolio import rows — excluded from analytics when `includeExternal` is false. */
export function filterTradesForAnalytics(
  trades: TradeRecord[],
  includeExternal: boolean,
): TradeRecord[] {
  if (includeExternal) return trades;
  return trades.filter((t) => !isExternalTrade(t));
}

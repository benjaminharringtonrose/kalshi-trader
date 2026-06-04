import type { TradeRecord } from "./types";

/** Synced from `functions/src/services/kalshi-external-trade-sync.ts`. */
export const KALSHI_APP_IMPORT_STRATEGY = "kalshi-app";
export const KALSHI_APP_IMPORT_ENTRY_REASON = "Imported from Kalshi account fills";

export function isArchivedTrade(
  trade: Pick<TradeRecord, "archived">,
): boolean {
  return trade.archived === true;
}

export function isTrackedTrade(trade: Pick<TradeRecord, "archived">): boolean {
  return !isArchivedTrade(trade);
}

export function filterTrackedTrades(trades: TradeRecord[]): TradeRecord[] {
  return trades.filter(isTrackedTrade);
}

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
  const tracked = filterTrackedTrades(trades);
  if (includeExternal) return tracked;
  return tracked.filter((t) => !isExternalTrade(t));
}

import type { TradeRecord } from "../types";

/** Synced from `services/kalshi-external-trade-sync.ts`. */
export const KALSHI_APP_IMPORT_STRATEGY = "kalshi-app";
export const KALSHI_APP_IMPORT_ENTRY_REASON = "Imported from Kalshi account fills";

/** Archived by `reset_paper` — kept for training, not shown in UI or active bot logic. */
export function isArchivedTrade(
  trade: Pick<TradeRecord, "archived">,
): boolean {
  return trade.archived === true;
}

/** Bot/UI-active trade (inverse of {@link isArchivedTrade}). */
export function isTrackedTrade(trade: Pick<TradeRecord, "archived">): boolean {
  return !isArchivedTrade(trade);
}

/** Kalshi portfolio import rows — excluded from GRU training and inference sequences. */
export function isExternalTrade(trade: TradeRecord): boolean {
  if (trade.external === true) return true;
  if ((trade.strategy ?? "").trim() === KALSHI_APP_IMPORT_STRATEGY) return true;
  const reason = (trade.entryReason ?? "").toLowerCase();
  if (reason.includes(KALSHI_APP_IMPORT_ENTRY_REASON.toLowerCase())) return true;
  return false;
}

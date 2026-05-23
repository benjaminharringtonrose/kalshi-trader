import type { TradeRecord } from "./types";

export function isExternalTrade(trade: TradeRecord): boolean {
  return trade.external === true;
}

/** Kalshi app / portfolio import rows — excluded from analytics when `includeExternal` is false. */
export function filterTradesForAnalytics(
  trades: TradeRecord[],
  includeExternal: boolean,
): TradeRecord[] {
  if (includeExternal) return trades;
  return trades.filter((t) => !isExternalTrade(t));
}

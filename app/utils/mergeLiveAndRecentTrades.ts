import type { TradeRecord } from "./types";
import { isLiveTradeStatus } from "./mergeLiveTrades";

/** Merge live-trades listener rows with recent-trades open rows (blotter parity). */
export function mergeLiveAndRecentTrades(
  liveTrades: TradeRecord[],
  recentTrades: TradeRecord[],
): TradeRecord[] {
  const byId = new Map<string, TradeRecord>();
  for (const trade of liveTrades) {
    if (trade.id) byId.set(trade.id, trade);
  }
  for (const trade of recentTrades) {
    if (!trade.id || byId.has(trade.id)) continue;
    if (isLiveTradeStatus(trade.status)) {
      byId.set(trade.id, trade);
    }
  }
  return [...byId.values()];
}

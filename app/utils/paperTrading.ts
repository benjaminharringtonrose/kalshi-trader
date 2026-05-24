import type { BotStatus, RuntimeConfig, TradeRecord } from "./types";

/**
 * Firestore `bot/state` updates immediately on paper/live toggle (`paperTradeOverride`);
 * `bot/config.paperTrade` is the fallback when the override is absent.
 */
export function isPaperTradingEffective(
  status: BotStatus | null | undefined,
  config: RuntimeConfig | null | undefined,
): boolean {
  return typeof status?.paperTradeOverride === "boolean"
    ? status.paperTradeOverride
    : (config?.paperTrade ?? true);
}

/**
 * Legacy trades without `paperTrade` are treated as matching the active mode.
 * Explicit `paperTrade: true|false` rows only appear in that mode.
 */
export function tradeMatchesPaperMode(
  trade: TradeRecord,
  isPaper: boolean,
): boolean {
  return trade.paperTrade === undefined || trade.paperTrade === isPaper;
}

export function filterTradesForPaperMode(
  trades: TradeRecord[],
  isPaper: boolean,
): TradeRecord[] {
  return trades.filter((t) => tradeMatchesPaperMode(t, isPaper));
}

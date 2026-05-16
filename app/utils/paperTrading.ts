import type { BotStatus, RuntimeConfig } from "./types";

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

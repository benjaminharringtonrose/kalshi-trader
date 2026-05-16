import type { BotStatus, RuntimeConfig } from "./types";

export type PaperTradingDisplay = "unknown" | "paper" | "live";

/**
 * Resolved paper vs live badge source: override on `bot/state` else `bot/config.paperTrade`.
 * Returns `unknown` until at least one source is loaded so we don't default to paper on cold start.
 */
export function resolvePaperTradingDisplay(
  status: BotStatus | null | undefined,
  config: RuntimeConfig | null | undefined,
): PaperTradingDisplay {
  if (typeof status?.paperTradeOverride === "boolean") {
    return status.paperTradeOverride ? "paper" : "live";
  }
  if (config != null) {
    return config.paperTrade ? "paper" : "live";
  }
  return "unknown";
}

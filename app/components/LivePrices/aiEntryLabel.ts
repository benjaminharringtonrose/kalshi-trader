import type { TradeRecord } from "../../utils/types";

/** AI entry prediction shown on live price cards (open / partial / pending trade). */
export type PriceCardAiEntryLabel =
  | "predicted_win"
  | "predicted_loss"
  | "not_applied";

export const PRICE_CARD_AI_ENTRY_COPY: Record<
  PriceCardAiEntryLabel,
  { short: string; accessibility: string }
> = {
  predicted_win: {
    short: "WIN",
    accessibility: "AI predicted win at entry",
  },
  predicted_loss: {
    short: "LOSS",
    accessibility: "AI predicted loss at entry",
  },
  not_applied: {
    short: "NO AI",
    accessibility: "AI prediction not applied at entry",
  },
};

function tradeHasAiPrediction(trade: TradeRecord): boolean {
  if (trade.aiPredLabel === "win" || trade.aiPredLabel === "loss") return true;
  return trade.aiPredWinProb != null && Number.isFinite(trade.aiPredWinProb);
}

/**
 * Pick which open/live trade should drive the price-card AI badge for a prefix.
 * Newer external imports must not mask an older bot entry that already has AI fields.
 * Expects `trades` newest-first (see `mergeLiveTrades` / `liveTradesFromRecent`).
 */
export function pickPriceCardAiSourceTrade(
  trades: TradeRecord[],
  prefix: string,
): TradeRecord | undefined {
  const prefixTrades = trades.filter((t) => t.ticker.startsWith(prefix));
  if (prefixTrades.length === 0) return undefined;

  const withAi = prefixTrades.filter(tradeHasAiPrediction);
  if (withAi.length > 0) return withAi[0];

  const nonExternal = prefixTrades.find((t) => !t.external);
  return nonExternal ?? prefixTrades[0];
}

/** Latest live trade for a symbol prefix, or null when none. */
export function priceCardAiEntryLabelFromTrade(
  trade: TradeRecord | undefined,
): PriceCardAiEntryLabel | null {
  if (!trade) return null;
  if (trade.aiPredLabel === "win") return "predicted_win";
  if (trade.aiPredLabel === "loss") return "predicted_loss";
  if (trade.aiPredWinProb != null && Number.isFinite(trade.aiPredWinProb)) {
    return trade.aiPredWinProb >= 0.5 ? "predicted_win" : "predicted_loss";
  }
  return "not_applied";
}

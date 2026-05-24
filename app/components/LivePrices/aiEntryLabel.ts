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

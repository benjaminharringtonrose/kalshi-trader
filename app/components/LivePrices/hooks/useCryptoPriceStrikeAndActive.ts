import { useMemo } from "react";
import { useSelector } from "react-redux";
import {
  selectAiModelConfidenceGate,
  selectLiveTrades,
  selectLiveTradesHydrated,
  selectPositions,
  selectRecentTrades,
  selectScannedMarkets,
  selectSignals,
} from "../../../store/selectors";
import { DEFAULT_AI_DECISION_THRESHOLD } from "../../AnalyticsModelView/constants";
import { isLiveTradeStatus } from "../../../utils/mergeLiveTrades";
import { isOpenSectionTrade } from "../../TradeBlotter/utils";
import {
  pickPriceCardAiSourceTrade,
  priceCardAiEntryLabelFromTrade,
  type PriceCardAiEntryLabel,
} from "../aiEntryLabel";
import { referenceStrikeForDistance, parseStrike } from "../utils";

export interface LivePriceProductRow {
  id: string;
  symbol: string;
}

/**
 * Per-visible-product strike used for “% from strike” and whether the card is ACTIVE
 * (open blotter trade or non-zero position for that Kalshi prefix).
 */
export const useCryptoPriceStrikeAndActive = (
  visibleProducts: readonly LivePriceProductRow[],
) => {
  const trades = useSelector(selectRecentTrades);
  const { threshold: aiConfidenceThreshold } = useSelector(
    selectAiModelConfidenceGate,
  );
  const activeAiThreshold =
    aiConfidenceThreshold ?? DEFAULT_AI_DECISION_THRESHOLD;
  const liveTrades = useSelector(selectLiveTrades);
  const liveTradesHydrated = useSelector(selectLiveTradesHydrated);
  const positions = useSelector(selectPositions);
  const scannedMarkets = useSelector(selectScannedMarkets);
  const signals = useSelector(selectSignals);

  return useMemo(() => {
    const distanceStrikes: Record<string, number> = {};
    const active: Record<string, boolean> = {};
    const aiEntryLabel: Record<string, PriceCardAiEntryLabel> = {};
    /** OPEN blotter: open/partial only (not pending). */
    const openTrades = liveTrades.filter(isOpenSectionTrade);
    const liveTradesForAi = liveTrades.filter((t) => isLiveTradeStatus(t.status));
    for (const p of visibleProducts) {
      const prefix = `KX${p.symbol}`;
      const hasOpenTrade = openTrades.some((t) => t.ticker.startsWith(prefix));
      const hasPosition = positions.some(
        (pos) =>
          pos.ticker.startsWith(prefix) &&
          (pos.yesContracts > 0 || pos.noContracts > 0),
      );
      active[p.symbol] = hasOpenTrade || hasPosition;
      const trade = openTrades.find((t) => t.ticker.startsWith(prefix));
      const liveTrade = pickPriceCardAiSourceTrade(liveTradesForAi, prefix);
      if (liveTradesHydrated) {
        const aiLabel =
          priceCardAiEntryLabelFromTrade(liveTrade, activeAiThreshold) ??
          (active[p.symbol] ? "not_applied" : null);
        if (aiLabel) aiEntryLabel[p.symbol] = aiLabel;
      }
      let tradeStrike: number | null = null;
      if (trade) {
        const s = parseStrike(trade.title);
        if (s !== null) {
          tradeStrike = s;
        }
      }
      const ref =
        tradeStrike === null
          ? referenceStrikeForDistance(prefix, scannedMarkets, signals, trades)
          : null;
      const dist = tradeStrike ?? ref;
      if (dist !== null) distanceStrikes[p.symbol] = dist;
    }
    return {
      distanceStrikeBySymbol: distanceStrikes,
      activeBySymbol: active,
      aiEntryLabelBySymbol: aiEntryLabel,
    };
  }, [
    trades,
    liveTrades,
    liveTradesHydrated,
    positions,
    scannedMarkets,
    signals,
    visibleProducts,
    activeAiThreshold,
  ]);
};

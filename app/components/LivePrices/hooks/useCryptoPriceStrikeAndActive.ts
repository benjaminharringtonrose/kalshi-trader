import { useMemo } from "react";
import { useAppSelector } from "../../../store/store";
import {
  selectAiModelConfidenceGate,
  selectLiveTradesHydrated,
} from "../../../store/selectors";
import {
  selectPriceCardMarketIndex,
  selectPriceCardReferenceStrikeInputs,
} from "../../../store/priceCardMarketSelectors";
import { DEFAULT_AI_DECISION_THRESHOLD } from "../../AnalyticsModelView/constants";
import {
  pickPriceCardAiSourceTrade,
  priceCardAiEntryLabelFromTrade,
  type PriceCardAiEntryLabel,
} from "../aiEntryLabel";
import { getLiveCryptoAssetBySymbol } from "../../../utils/liveCryptoAssets";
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
  const { threshold: aiConfidenceThreshold } = useAppSelector(
    selectAiModelConfidenceGate,
  );
  const activeAiThreshold =
    aiConfidenceThreshold ?? DEFAULT_AI_DECISION_THRESHOLD;
  const liveTradesHydrated = useAppSelector(selectLiveTradesHydrated);
  const marketIndex = useAppSelector(selectPriceCardMarketIndex);
  const referenceInputs = useAppSelector(selectPriceCardReferenceStrikeInputs);

  return useMemo(() => {
    const distanceStrikes: Record<string, number> = {};
    const active: Record<string, boolean> = {};
    const aiEntryLabel: Record<string, PriceCardAiEntryLabel> = {};

    for (const p of visibleProducts) {
      const prefix =
        getLiveCryptoAssetBySymbol(p.symbol)?.kalshiPrefix ?? `KX${p.symbol}`;
      const openTrade = marketIndex.openTradeByPrefix[prefix];
      const hasOpenTrade = openTrade !== undefined;
      const hasPosition = marketIndex.positionActiveByPrefix[prefix] ?? false;
      active[p.symbol] = hasOpenTrade || hasPosition;

      const liveTrade = pickPriceCardAiSourceTrade(
        marketIndex.liveAiTradesByPrefix[prefix] ?? [],
        prefix,
      );
      if (liveTradesHydrated) {
        const aiLabel =
          priceCardAiEntryLabelFromTrade(liveTrade, activeAiThreshold) ??
          (active[p.symbol] ? "not_applied" : null);
        if (aiLabel) aiEntryLabel[p.symbol] = aiLabel;
      }

      let tradeStrike: number | null = null;
      if (openTrade) {
        const s = parseStrike(openTrade.title);
        if (s !== null) {
          tradeStrike = s;
        }
      }
      const ref =
        tradeStrike === null
          ? referenceStrikeForDistance(
              prefix,
              referenceInputs.scannedMarkets,
              referenceInputs.signals,
              referenceInputs.recentTrades,
            )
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
    marketIndex,
    referenceInputs,
    visibleProducts,
    activeAiThreshold,
    liveTradesHydrated,
  ]);
};

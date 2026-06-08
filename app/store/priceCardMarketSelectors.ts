import { createSelector } from "@reduxjs/toolkit";
import type { TradeRecord } from "../utils/types";
import { isLiveTradeStatus } from "../utils/mergeLiveTrades";
import { isOpenSectionTrade } from "../components/TradeBlotter/utils";
import { kalshiPrefixForTicker } from "../utils/liveCryptoAssets";
import {
  selectLiveTrades,
  selectPositions,
  selectRecentTrades,
  selectScannedMarkets,
  selectSignals,
} from "./selectors";

export type PriceCardMarketIndex = {
  openTradeByPrefix: Record<string, TradeRecord | undefined>;
  liveAiTradesByPrefix: Record<string, TradeRecord[]>;
  positionActiveByPrefix: Record<string, boolean>;
};

export const selectPriceCardMarketIndex = createSelector(
  [selectLiveTrades, selectPositions],
  (liveTrades, positions): PriceCardMarketIndex => {
    const openTradeByPrefix: Record<string, TradeRecord | undefined> = {};
    const liveAiTradesByPrefix: Record<string, TradeRecord[]> = {};

    for (const trade of liveTrades) {
      const prefix = kalshiPrefixForTicker(trade.ticker);
      if (!prefix) continue;
      if (isOpenSectionTrade(trade) && openTradeByPrefix[prefix] === undefined) {
        openTradeByPrefix[prefix] = trade;
      }
      if (isLiveTradeStatus(trade.status)) {
        (liveAiTradesByPrefix[prefix] ??= []).push(trade);
      }
    }

    const positionActiveByPrefix: Record<string, boolean> = {};
    for (const pos of positions) {
      const prefix = kalshiPrefixForTicker(pos.ticker);
      if (!prefix) continue;
      if (pos.yesContracts > 0 || pos.noContracts > 0) {
        positionActiveByPrefix[prefix] = true;
      }
    }

    return { openTradeByPrefix, liveAiTradesByPrefix, positionActiveByPrefix };
  },
);

/** Inputs for reference strike lookup — changes less often than per-card output. */
export const selectPriceCardReferenceStrikeInputs = createSelector(
  [selectRecentTrades, selectScannedMarkets, selectSignals],
  (recentTrades, scannedMarkets, signals) => ({
    recentTrades,
    scannedMarkets,
    signals,
  }),
);

import { createSelector } from "@reduxjs/toolkit";
import type { RootState } from "./store";

/** --- bot --- */
export const selectBotStatus = (state: RootState) => state.bot.status;
export const selectBotRisk = (state: RootState) => state.bot.risk;
export const selectBotConfig = (state: RootState) => state.bot.config;
export const selectBotAiModel = (state: RootState) => state.bot.aiModel;
export const selectBotConnected = (state: RootState) => state.bot.connected;
export const selectBotPersistedKalshiBalance = (state: RootState) =>
  state.bot.persistedKalshiBalance;

/** Memoized AI gate numbers from runtime config (single subscription vs three). */
export const selectAiModelConfidenceGate = createSelector(
  [selectBotConfig],
  (config) => ({
    threshold: config?.aiModelConfidenceThreshold,
    lower: config?.aiModelConfidenceLowerBound,
    upper: config?.aiModelConfidenceUpperBound,
  }),
);

/** --- trades --- */
export const selectRecentTrades = (state: RootState) =>
  state.trades.recentTrades;
export const selectRecentTradesHydrated = (state: RootState) =>
  state.trades.recentTradesListenerHydrated;
export const selectLiveTrades = (state: RootState) => state.trades.liveTrades;
export const selectLiveTradesHydrated = (state: RootState) =>
  state.trades.liveTradesListenerHydrated;

/** Overview panel: risk doc and recent-trades listener both ready. */
export const selectOverviewPanelReady = createSelector(
  [selectBotRisk, selectRecentTradesHydrated],
  (risk, tradesListenerHydrated) => risk !== null && tradesListenerHydrated,
);

/** Dashboard home shell: connected, bot docs hydrated, realtime trades listener ready. */
export const selectHomeFirestoreReady = createSelector(
  [
    selectBotConnected,
    selectBotStatus,
    selectBotConfig,
    selectBotRisk,
    selectRecentTradesHydrated,
  ],
  (connected, status, config, risk, tradesListenerHydrated) =>
    Boolean(
      connected &&
        status !== null &&
        config !== null &&
        risk !== null &&
        tradesListenerHydrated,
    ),
);

export const selectFullHistoryTrades = (state: RootState) =>
  state.trades.fullHistoryTrades;
export const selectFullHistoryStale = (state: RootState) =>
  state.trades.fullHistoryStale;

/** --- positions --- */
export const selectPositions = (state: RootState) => state.positions.positions;

/** --- signals --- */
export const selectSignals = (state: RootState) => state.signals.signals;
export const selectScannedMarkets = (state: RootState) =>
  state.signals.scannedMarkets;

/** --- alerts --- */
export const selectAlerts = (state: RootState) => state.alerts.alerts;

/** --- crypto prices --- */
export const selectCryptoPricesState = (state: RootState) => state.cryptoPrices;

/** --- ui --- */
export const selectShowExternalTrades = (state: RootState) =>
  state.ui.showExternalTrades;

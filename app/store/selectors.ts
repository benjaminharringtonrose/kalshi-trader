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
export const selectRecentTrades = (state: RootState) => state.trades.recentTrades;
export const selectRecentTradesListenerHydrated = (state: RootState) =>
  state.trades.recentTradesListenerHydrated;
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

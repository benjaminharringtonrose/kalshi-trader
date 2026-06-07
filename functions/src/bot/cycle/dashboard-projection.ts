/**
 * Dashboard projection: build the `bot/config` runtime mirror that the app UI
 * reads, and write the three status documents (`bot/risk`, `bot/config`,
 * `bot/signals+scanned`) with per-instance dedup so unchanged payloads don't
 * spam Firestore.
 *
 * Lives alongside the cycle code (rather than under `services/`) because it's
 * a presentation concern owned by the trading engine — not an engine-external
 * service.
 */
import { config } from "../../config";
import type {
  PersistedState,
  Signal,
  ScannedMarket,
} from "../../types";
import {
  saveRisk,
  saveConfig,
  saveSignalsAndScanned,
  type RiskOverridesByMarket,
} from "../../persistence/firestore-persistence";
import { stableJson } from "../../utils/stable-json";
import type { RiskManager } from "../policy/risk";

/**
 * Snapshot of all runtime-tunable config that the dashboard mirrors. Adding a
 * new field here is part of the "wire a config knob to the UI" recipe — keep
 * fields flat / serializable.
 */
export type RuntimeConfigMirror = ReturnType<typeof buildRuntimeConfigMirror>;

export function buildRuntimeConfigMirror(
  riskOverridesByMarket: RiskOverridesByMarket,
) {
  return {
    scanIntervalMs: config.scanIntervalMs,
    minEdgePct: config.momentum.minEdgePct,
    minVolume: config.signal.minVolume,
    shortTermMaxCloseHours: config.signal.shortTermMaxCloseHours,
    shortTermMinCloseMinutes: config.signal.shortTermMinCloseMinutes,
    minMinutesAfterOpen: config.signal.minMinutesAfterOpen,
    coinFlipMaxMidDeviation: config.signal.coinFlipMaxMidDeviation,
    minMinutesBeforeClose: config.signal.minMinutesBeforeClose,
    maxMinutesToClose: config.signal.maxMinutesToClose,
    disabledEntryHoursEt: [...config.signal.disabledEntryHoursEt],
    entryHoursStrictModeEnabled: config.signal.entryHoursStrictModeEnabled,
    entryHoursStrictMinStrikeDistancePct:
      config.signal.entryHoursStrictMinStrikeDistancePct,
    maxPositionSize: config.risk.maxPositionSize,
    maxOpenPositions: config.risk.maxOpenPositions,
    dailyLossLimit: config.risk.dailyLossLimit,
    totalCapitalLimit: config.risk.totalCapitalLimit,
    lossStreakPauseEnabled: config.risk.lossStreakPauseEnabled,
    lossStreakMinLosses: config.risk.lossStreakMinLosses,
    lossStreakWindowMinutes: config.risk.lossStreakWindowMinutes,
    lossStreakMaxLossAmount: config.risk.lossStreakMaxLossAmount,
    lossStreakAutoResumeAfterHours: config.risk.lossStreakAutoResumeAfterHours,
    paperTrade: config.paperTrade,
    minStrikeDistancePct: config.momentum.minStrikeDistancePct,
    positionSizingMode: config.momentum.positionSizingMode,
    positionSizingTrendWeight: config.momentum.positionSizingTrendWeight,
    positionSizingSpreadRef: config.momentum.positionSizingSpreadRef,
    maxSpread: config.momentum.maxSpread,
    maxDirectionalSpread: config.momentum.maxDirectionalSpread,
    minDisplacement: config.momentum.minDisplacement,
    minTrendStrength: config.momentum.minTrendStrength,
    volumeMinTrendForEntry: config.momentum.volumeMinTrendForEntry,
    minEntryImpliedAsk: config.momentum.minEntryImpliedAsk,
    maxEntryImpliedAsk: config.momentum.maxEntryImpliedAsk,
    cheapEntryMaxImpliedAsk: config.momentum.cheapEntryMaxImpliedAsk,
    cheapEntryMinEdgeMultiplier: config.momentum.cheapEntryMinEdgeMultiplier,
    cheapEntryMinTrendStrengthMultiplier:
      config.momentum.cheapEntryMinTrendStrengthMultiplier,
    topUpEnabled: config.momentum.topUpEnabled,
    topUpMinSpotVsStrikePct: config.momentum.topUpMinSpotVsStrikePct,
    topUpCooldownSec: Math.max(
      0,
      Math.round(config.momentum.topUpCooldownMs / 1000),
    ),
    topUpMinCyclesSinceOpen: config.momentum.topUpMinCyclesSinceOpen,
    topUpMinMinutesSinceFirstOpen: Math.max(
      0,
      Math.round(config.momentum.topUpMinMsSinceFirstOpen / 60_000),
    ),
    topUpMaxCount: config.momentum.topUpMaxCount,
    topUpEdgeMultiplier: config.momentum.topUpEdgeMultiplier,
    topUpTrendMultiplier: config.momentum.topUpTrendMultiplier,
    topUpMaxMinutesToClose: config.momentum.topUpMaxMinutesToClose,
    earlyTakeProfitEnabled: config.exit.earlyTakeProfitEnabled,
    earlyTakeProfitPrice: config.exit.earlyTakeProfitPrice,
    earlyTakeProfitMinMinutesLeft: config.exit.earlyTakeProfitMinMinutesLeft,
    earlyTakeProfitMaxSpotDistancePct:
      config.exit.earlyTakeProfitMaxSpotDistancePct,
    earlyCutLossEnabled: config.exit.earlyCutLossEnabled,
    earlyCutLossPrice: config.exit.earlyCutLossPrice,
    earlyCutLossMinMinutesLeft: config.exit.earlyCutLossMinMinutesLeft,
    exitMonitorEnabled: config.exit.enabled,
    stopLossPct: config.exit.stopLossPct,
    stopLossSpotProximityPct: config.exit.stopLossSpotProximityPct,
    cryptoEventPrefixes: [...config.markets.cryptoEventPrefixes],
    rsiExhaustionGateEnabled: config.momentum.rsiExhaustionGateEnabled,
    rsiExhaustionMaxEntry15mYes: config.momentum.rsiExhaustionMaxEntry15mYes,
    highEdgeDeferEnabled: config.momentum.highEdgeDeferEnabled,
    dualLegEdgeSelectionEnabled: config.momentum.dualLegEdgeSelectionEnabled,
    highEdgeDeferMinEdgePct: config.momentum.highEdgeDeferMinEdgePct,
    highEdgeDeferMaxMarketAgeMinutes:
      config.momentum.highEdgeDeferMaxMarketAgeMinutes,
    highEdgeDeferMinSpread: config.momentum.highEdgeDeferMinSpread,
    highEdgeDeferThinHistoryExtraSnapshots:
      config.momentum.highEdgeDeferThinHistoryExtraSnapshots,
    aiModelEnabled: config.aiModel.blockInBandLosses,
    aiModelBlockInBandLosses: config.aiModel.blockInBandLosses,
    aiModelConfidenceThreshold: config.aiModel.confidenceThreshold,
    aiModelConfidenceLowerBound: config.aiModel.confidenceLowerBound,
    aiModelConfidenceUpperBound: config.aiModel.confidenceUpperBound,
    aiDecisionMultiplier: config.aiModel.aiDecisionMultiplier,
    aiLossDecisionMultiplier: config.aiModel.aiLossDecisionMultiplier,
    spotMovePushEnabled: config.spotMovePush.enabled,
    spotMovePushMinMovePctByPrefix: {
      ...config.spotMovePush.minMovePctByPrefix,
    },
    spotMovePushWatchPrefixes: [...config.spotMovePush.watchPrefixes],
    perMarketOverrides: riskOverridesByMarket,
  };
}

/**
 * Per warm-instance dedup so identical payloads aren't re-written every cycle.
 * Kept as module-state — Cloud Functions warm instances are short-lived enough
 * that the memory footprint is negligible.
 */
let lastSavedRiskJson = "";
let lastSavedConfigJson = "";
let lastSavedSignalsJson = "";

/**
 * Visible-for-tests reset of dedup caches. Production code never needs this.
 */
export function __resetDashboardDedupCaches(): void {
  lastSavedRiskJson = "";
  lastSavedConfigJson = "";
  lastSavedSignalsJson = "";
}

export async function writeStatusDocs(
  state: PersistedState,
  riskManager: RiskManager,
  signals: Signal[],
  scannedMarkets: ScannedMarket[],
  riskOverridesByMarket: RiskOverridesByMarket,
): Promise<void> {
  void state;

  const riskPayload = riskManager.getStatus();
  const riskJson = stableJson(riskPayload);
  if (riskJson !== lastSavedRiskJson) {
    await saveRisk(riskPayload);
    lastSavedRiskJson = riskJson;
  }

  const runtimeConfig = buildRuntimeConfigMirror(riskOverridesByMarket);
  const configJson = stableJson(runtimeConfig);
  if (configJson !== lastSavedConfigJson) {
    await saveConfig(runtimeConfig);
    lastSavedConfigJson = configJson;
  }

  const signalsPayload = { signals, scannedMarkets };
  const signalsJson = stableJson(signalsPayload);
  if (signalsJson !== lastSavedSignalsJson) {
    await saveSignalsAndScanned(signals, scannedMarkets);
    lastSavedSignalsJson = signalsJson;
  }
}

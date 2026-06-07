import { FIFTEEN_MINUTE_SCANNER_DEFAULTS } from "@/utils/fifteenMinuteDefaults";
import {
  DEFAULT_CRYPTO_EVENT_PREFIXES,
  DEFAULT_SPOT_MOVE_MIN_MOVE_PCT,
  DEFAULT_SPOT_MOVE_PUSH_WATCH_PREFIXES,
  buildDefaultSpotMoveMinMovePctByPrefix,
  normalizeCryptoPrefixes,
  normalizeSpotMoveMinMovePctByPrefix,
} from "@/utils/scanMarkets";
import { RuntimeConfig } from "@/utils/types";
import { MAX_LOSS_STREAK_AUTO_RESUME_HOURS } from "./constants";

export function clampLossStreakAutoResumeHours(n: number | undefined): number {
  return Math.min(MAX_LOSS_STREAK_AUTO_RESUME_HOURS, Math.max(0, n ?? 0));
}

export function normalizeEntryHoursEt(hours: number[] | undefined): number[] {
  if (!hours) return [];
  return [...new Set(hours)]
    .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23)
    .sort((a, b) => a - b);
}

export function entryHoursEqual(
  a: number[] | undefined,
  b: number[] | undefined,
): boolean {
  const na = normalizeEntryHoursEt(a);
  const nb = normalizeEntryHoursEt(b);
  if (na.length !== nb.length) return false;
  return na.every((v, i) => v === nb[i]);
}

export function formatEtHourLabel(hour24: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const ampm = h < 12 ? "AM" : "PM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `ET ${hour12} ${ampm}`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function snapToStep(v: number, step: number, min: number): number {
  return Math.round((v - min) / step) * step + min;
}

function resolveSpotMoveMinMovePctByPrefix(
  scopedCfg: RuntimeConfig,
): Record<string, number> {
  if (scopedCfg.spotMovePushMinMovePctByPrefix) {
    return normalizeSpotMoveMinMovePctByPrefix(
      scopedCfg.spotMovePushMinMovePctByPrefix,
    );
  }
  const fallback =
    scopedCfg.spotMovePushMinMovePct ?? DEFAULT_SPOT_MOVE_MIN_MOVE_PCT;
  return buildDefaultSpotMoveMinMovePctByPrefix(fallback);
}

export function createDefaultLocal() {
  return {
    maxPositionSize: 50,
    maxOpenPositions: 5,
    dailyLossLimit: 500,
    totalCapitalLimit: 250,
    ...FIFTEEN_MINUTE_SCANNER_DEFAULTS,
    minMinutesAfterOpen: 0,
    minMinutesBeforeClose: 0,
    maxMinutesToClose: 15,
    disabledEntryHoursEt: [] as number[],
    entryHoursStrictModeEnabled: false,
    entryHoursStrictMinStrikeDistancePct: 0.5,
    minStrikeDistancePct: 0.15,
    maxSpread: 0.06,
    maxDirectionalSpread: 0,
    minDisplacement: 0.005,
    minTrendStrength: 0.6,
    volumeMinTrendForEntry: 0.2,
    rsiExhaustionGateEnabled: false,
    rsiExhaustionMaxEntry15mYes: 72,
    topUpEnabled: false,
    topUpCooldownSec: 60,
    topUpMinCyclesSinceOpen: 5,
    topUpMinMinutesSinceFirstOpen: 5,
    topUpMaxMinutesToClose: 8,
    topUpMaxCount: 1,
    topUpEdgeMultiplier: 1.5,
    topUpTrendMultiplier: 1.3,
    topUpMinSpotVsStrikePct: 0.2,
    earlyTakeProfitEnabled: false,
    earlyTakeProfitPrice: 0.95,
    earlyTakeProfitMinMinutesLeft: 8,
    earlyTakeProfitMaxSpotDistancePct: 0.03,
    earlyCutLossEnabled: false,
    earlyCutLossPrice: 0.05,
    earlyCutLossMinMinutesLeft: 8,
    exitMonitorEnabled: true,
    stopLossPct: 18,
    stopLossSpotProximityPct: 0.5,
    cryptoEventPrefixes: [...DEFAULT_CRYPTO_EVENT_PREFIXES],
    highEdgeDeferEnabled: true,
    highEdgeDeferMinEdgePct: 20,
    highEdgeDeferMaxMarketAgeMinutes: 3,
    highEdgeDeferMinSpread: 0.04,
    highEdgeDeferThinHistoryExtraSnapshots: 0,
    positionSizingMode: "edge" as "edge" | "trend_spread",
    positionSizingTrendWeight: 0.5,
    positionSizingSpreadRef: 0.15,
    lossStreakPauseEnabled: false,
    lossStreakMinLosses: 3,
    lossStreakWindowMinutes: 60,
    lossStreakMaxLossAmount: 50,
    lossStreakAutoResumeAfterHours: 0,
    aiModelBlockInBandLosses: false,
    aiModelConfidenceThreshold: 0.68,
    aiModelConfidenceLowerBound: 0.45,
    aiModelConfidenceUpperBound: 0.95,
    aiDecisionMultiplier: 1,
    aiLossDecisionMultiplier: 1,
    spotMovePushEnabled: true,
    spotMovePushMinMovePctByPrefix: buildDefaultSpotMoveMinMovePctByPrefix(),
    spotMovePushWatchPrefixes: [...DEFAULT_SPOT_MOVE_PUSH_WATCH_PREFIXES],
    minEntryImpliedAsk: 0.55,
    maxEntryImpliedAsk: 0.88,
    cheapEntryMaxImpliedAsk: 0.65,
    cheapEntryMinEdgeMultiplier: 1.5,
    cheapEntryMinTrendStrengthMultiplier: 1.2,
    dualLegEdgeSelectionEnabled: false,
  };
}

export type ControlsFormState = ReturnType<typeof createDefaultLocal>;

/** Build editable local state from merged runtime config (global or global + per-market). */
export function localFromRuntimeConfig(
  scopedCfg: RuntimeConfig,
): ControlsFormState {
  return {
    maxPositionSize: scopedCfg.maxPositionSize,
    maxOpenPositions: scopedCfg.maxOpenPositions,
    dailyLossLimit: scopedCfg.dailyLossLimit,
    totalCapitalLimit: scopedCfg.totalCapitalLimit,
    ...FIFTEEN_MINUTE_SCANNER_DEFAULTS,
    minMinutesAfterOpen: scopedCfg.minMinutesAfterOpen ?? 0,
    minMinutesBeforeClose: scopedCfg.minMinutesBeforeClose ?? 0,
    maxMinutesToClose: scopedCfg.maxMinutesToClose ?? 15,
    disabledEntryHoursEt: normalizeEntryHoursEt(scopedCfg.disabledEntryHoursEt),
    entryHoursStrictModeEnabled: scopedCfg.entryHoursStrictModeEnabled ?? false,
    entryHoursStrictMinStrikeDistancePct:
      scopedCfg.entryHoursStrictMinStrikeDistancePct ?? 0.5,
    minStrikeDistancePct: scopedCfg.minStrikeDistancePct ?? 0.15,
    maxSpread: scopedCfg.maxSpread ?? 0.06,
    maxDirectionalSpread: scopedCfg.maxDirectionalSpread ?? 0,
    minDisplacement: scopedCfg.minDisplacement ?? 0.005,
    minTrendStrength: scopedCfg.minTrendStrength ?? 0.6,
    volumeMinTrendForEntry: scopedCfg.volumeMinTrendForEntry ?? 0.2,
    rsiExhaustionGateEnabled: scopedCfg.rsiExhaustionGateEnabled ?? false,
    rsiExhaustionMaxEntry15mYes: scopedCfg.rsiExhaustionMaxEntry15mYes ?? 72,
    topUpEnabled: scopedCfg.topUpEnabled ?? false,
    topUpCooldownSec: scopedCfg.topUpCooldownSec ?? 60,
    topUpMinCyclesSinceOpen: scopedCfg.topUpMinCyclesSinceOpen ?? 5,
    topUpMinMinutesSinceFirstOpen: scopedCfg.topUpMinMinutesSinceFirstOpen ?? 5,
    topUpMaxMinutesToClose: scopedCfg.topUpMaxMinutesToClose ?? 8,
    topUpMaxCount: scopedCfg.topUpMaxCount ?? 1,
    topUpEdgeMultiplier: scopedCfg.topUpEdgeMultiplier ?? 1.5,
    topUpTrendMultiplier: scopedCfg.topUpTrendMultiplier ?? 1.3,
    topUpMinSpotVsStrikePct: scopedCfg.topUpMinSpotVsStrikePct ?? 0.2,
    earlyTakeProfitEnabled: scopedCfg.earlyTakeProfitEnabled ?? false,
    earlyTakeProfitPrice: scopedCfg.earlyTakeProfitPrice ?? 0.95,
    earlyTakeProfitMinMinutesLeft: scopedCfg.earlyTakeProfitMinMinutesLeft ?? 8,
    earlyTakeProfitMaxSpotDistancePct:
      scopedCfg.earlyTakeProfitMaxSpotDistancePct ?? 0.03,
    earlyCutLossEnabled: scopedCfg.earlyCutLossEnabled ?? false,
    earlyCutLossPrice: scopedCfg.earlyCutLossPrice ?? 0.05,
    earlyCutLossMinMinutesLeft: scopedCfg.earlyCutLossMinMinutesLeft ?? 8,
    exitMonitorEnabled: scopedCfg.exitMonitorEnabled ?? true,
    stopLossPct: scopedCfg.stopLossPct ?? 18,
    stopLossSpotProximityPct: scopedCfg.stopLossSpotProximityPct ?? 0.5,
    cryptoEventPrefixes: normalizeCryptoPrefixes(
      scopedCfg.cryptoEventPrefixes?.length
        ? scopedCfg.cryptoEventPrefixes
        : DEFAULT_CRYPTO_EVENT_PREFIXES,
    ),
    highEdgeDeferEnabled: scopedCfg.highEdgeDeferEnabled ?? true,
    highEdgeDeferMinEdgePct: scopedCfg.highEdgeDeferMinEdgePct ?? 20,
    highEdgeDeferMaxMarketAgeMinutes:
      scopedCfg.highEdgeDeferMaxMarketAgeMinutes ?? 3,
    highEdgeDeferMinSpread: scopedCfg.highEdgeDeferMinSpread ?? 0.04,
    highEdgeDeferThinHistoryExtraSnapshots:
      scopedCfg.highEdgeDeferThinHistoryExtraSnapshots ?? 0,
    positionSizingMode: scopedCfg.positionSizingMode ?? "edge",
    positionSizingTrendWeight: scopedCfg.positionSizingTrendWeight ?? 0.5,
    positionSizingSpreadRef: scopedCfg.positionSizingSpreadRef ?? 0.15,
    lossStreakPauseEnabled: scopedCfg.lossStreakPauseEnabled ?? false,
    lossStreakMinLosses: scopedCfg.lossStreakMinLosses ?? 3,
    lossStreakWindowMinutes: scopedCfg.lossStreakWindowMinutes ?? 60,
    lossStreakMaxLossAmount: scopedCfg.lossStreakMaxLossAmount ?? 50,
    lossStreakAutoResumeAfterHours: clampLossStreakAutoResumeHours(
      scopedCfg.lossStreakAutoResumeAfterHours,
    ),
    aiModelBlockInBandLosses:
      scopedCfg.aiModelBlockInBandLosses ?? scopedCfg.aiModelEnabled ?? false,
    aiModelConfidenceThreshold: scopedCfg.aiModelConfidenceThreshold ?? 0.68,
    aiModelConfidenceLowerBound: scopedCfg.aiModelConfidenceLowerBound ?? 0.45,
    aiModelConfidenceUpperBound: scopedCfg.aiModelConfidenceUpperBound ?? 0.95,
    aiDecisionMultiplier: scopedCfg.aiDecisionMultiplier ?? 1,
    aiLossDecisionMultiplier: scopedCfg.aiLossDecisionMultiplier ?? 1,
    spotMovePushEnabled: scopedCfg.spotMovePushEnabled ?? true,
    spotMovePushMinMovePctByPrefix: resolveSpotMoveMinMovePctByPrefix(scopedCfg),
    spotMovePushWatchPrefixes: normalizeCryptoPrefixes(
      scopedCfg.spotMovePushWatchPrefixes?.length
        ? scopedCfg.spotMovePushWatchPrefixes
        : DEFAULT_SPOT_MOVE_PUSH_WATCH_PREFIXES,
    ),
    minEntryImpliedAsk: scopedCfg.minEntryImpliedAsk ?? 0.55,
    maxEntryImpliedAsk: scopedCfg.maxEntryImpliedAsk ?? 0.88,
    cheapEntryMaxImpliedAsk: scopedCfg.cheapEntryMaxImpliedAsk ?? 0.65,
    cheapEntryMinEdgeMultiplier: scopedCfg.cheapEntryMinEdgeMultiplier ?? 1.5,
    cheapEntryMinTrendStrengthMultiplier:
      scopedCfg.cheapEntryMinTrendStrengthMultiplier ?? 1.2,
    dualLegEdgeSelectionEnabled: scopedCfg.dualLegEdgeSelectionEnabled ?? false,
  };
}

/** When editing a per-market scope, early TP/CL always mirror root config (global-only knobs). */
export function applyGlobalOnlyEarlyExitFromRoot(
  state: ControlsFormState,
  rootCfg: RuntimeConfig,
): ControlsFormState {
  return {
    ...state,
    earlyTakeProfitEnabled: rootCfg.earlyTakeProfitEnabled ?? false,
    earlyTakeProfitPrice: rootCfg.earlyTakeProfitPrice ?? 0.95,
    earlyTakeProfitMinMinutesLeft: rootCfg.earlyTakeProfitMinMinutesLeft ?? 8,
    earlyTakeProfitMaxSpotDistancePct:
      rootCfg.earlyTakeProfitMaxSpotDistancePct ?? 0.03,
    earlyCutLossEnabled: rootCfg.earlyCutLossEnabled ?? false,
    earlyCutLossPrice: rootCfg.earlyCutLossPrice ?? 0.05,
    earlyCutLossMinMinutesLeft: rootCfg.earlyCutLossMinMinutesLeft ?? 8,
    aiModelBlockInBandLosses:
      rootCfg.aiModelBlockInBandLosses ?? rootCfg.aiModelEnabled ?? false,
    aiModelConfidenceThreshold: rootCfg.aiModelConfidenceThreshold ?? 0.68,
    aiModelConfidenceLowerBound: rootCfg.aiModelConfidenceLowerBound ?? 0.45,
    aiModelConfidenceUpperBound: rootCfg.aiModelConfidenceUpperBound ?? 0.95,
    aiDecisionMultiplier: rootCfg.aiDecisionMultiplier ?? 1,
    aiLossDecisionMultiplier: rootCfg.aiLossDecisionMultiplier ?? 1,
    rsiExhaustionGateEnabled: rootCfg.rsiExhaustionGateEnabled ?? false,
    rsiExhaustionMaxEntry15mYes: rootCfg.rsiExhaustionMaxEntry15mYes ?? 72,
    spotMovePushEnabled: rootCfg.spotMovePushEnabled ?? true,
    spotMovePushMinMovePctByPrefix: resolveSpotMoveMinMovePctByPrefix(rootCfg),
    spotMovePushWatchPrefixes: normalizeCryptoPrefixes(
      rootCfg.spotMovePushWatchPrefixes?.length
        ? rootCfg.spotMovePushWatchPrefixes
        : DEFAULT_SPOT_MOVE_PUSH_WATCH_PREFIXES,
    ),
  };
}

/**
 * Dashboard / `update_config` partial; merged into `bot/configOverrides` or per-market map.
 */

/**
 * Keys stripped before `saveConfigOverridesForMarket` in `update_config` — never stored
 * under per-market scope (see `functions/src/index.ts`). Includes early TP/CL (global exit rules).
 */
export interface GlobalRiskOverrides {
  maxPositionSize?: number;
  maxOpenPositions?: number;
  dailyLossLimit?: number;
  totalCapitalLimit?: number;
  /** Pause when this many losing settled trades occur within the window (global). */
  lossStreakPauseEnabled?: boolean;
  lossStreakMinLosses?: number;
  lossStreakWindowMinutes?: number;
  lossStreakMaxLossAmount?: number;
  /** Hours until auto-resume after loss-streak pause (0 = off). Global only. */
  lossStreakAutoResumeAfterHours?: number;
  /** Scanner horizon; dashboard pins defaults on global save (override via env). */
  shortTermMaxCloseHours?: number;
  shortTermMinCloseMinutes?: number;
  minMinutesAfterOpen?: number;
  minMinutesBeforeClose?: number;
  maxMinutesToClose?: number;
  disabledEntryHoursEt?: number[];
  entryHoursStrictModeEnabled?: boolean;
  entryHoursStrictMinStrikeDistancePct?: number;
  cryptoEventPrefixes?: string[];
  /** Global-only (not stored in per-market overrides). */
  rsiExhaustionGateEnabled?: boolean;
  /**
   * YES RSI cap on 15m crypto tickers only (`MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY_15M_YES`).
   * Global-only; applied only when `rsiExhaustionGateEnabled` is true. 0 = off.
   */
  rsiExhaustionMaxEntry15mYes?: number;
  /** Global-only (not stored in per-market overrides). */
  highEdgeDeferEnabled?: boolean;
  dualLegEdgeSelectionEnabled?: boolean;
  highEdgeDeferMinEdgePct?: number;
  highEdgeDeferMaxMarketAgeMinutes?: number;
  highEdgeDeferMinSpread?: number;
  highEdgeDeferThinHistoryExtraSnapshots?: number;
  /** Global-only (not stored in per-market overrides). */
  exitMonitorEnabled?: boolean;
  stopLossPct?: number;
  stopLossSpotProximityPct?: number;
  /** Global-only — early exit rules apply across all markets. */
  earlyTakeProfitEnabled?: boolean;
  earlyTakeProfitPrice?: number;
  earlyTakeProfitMinMinutesLeft?: number;
  earlyTakeProfitMaxSpotDistancePct?: number;
  earlyCutLossEnabled?: boolean;
  earlyCutLossPrice?: number;
  earlyCutLossMinMinutesLeft?: number;
  /** @deprecated Use `aiModelBlockInBandLosses`. */
  aiModelEnabled?: boolean;
  /** Global-only: block in-band predicted-loss entries. */
  aiModelBlockInBandLosses?: boolean;
  /** Global-only decision threshold for labeling win/loss. */
  aiModelConfidenceThreshold?: number;
  /** Global-only lower confidence bound (<= lower => predicted loss). */
  aiModelConfidenceLowerBound?: number;
  /** Global-only upper confidence bound (>= upper => predicted win). */
  aiModelConfidenceUpperBound?: number;
  /** Global-only: scales contracts on in-band predicted wins (1 = no scaling). */
  aiDecisionMultiplier?: number;
  aiLossDecisionMultiplier?: number;
  /** Global-only: Coinbase spot-move Expo push alerts. */
  spotMovePushEnabled?: boolean;
  /** Global-only: absolute % move over the spot window required to alert. */
  spotMovePushMinMovePct?: number;
  /** Global-only: per-asset min move % thresholds for spot-move pushes. */
  spotMovePushMinMovePctByPrefix?: Record<string, number>;
  /** Global-only: Kalshi prefixes to watch for spot-move pushes. */
  spotMovePushWatchPrefixes?: string[];
}

/**
 * Keys that may appear in global overrides and in per-market override blobs.
 */
export interface ScopedRiskOverrides {
  minStrikeDistancePct?: number;
  maxSpread?: number;
  /** When > 0, directional leg spread gate replaces combined `maxSpread` for entries. */
  maxDirectionalSpread?: number;
  minDisplacement?: number;
  /** Minimum up/down strength (0–1) from implied YES trend to allow entry. */
  minTrendStrength?: number;
  /** Skip entries when Coinbase spot volume trend (recent/prior 3m ratio) is below this; 0 = off. */
  volumeMinTrendForEntry?: number;
  topUpEnabled?: boolean;
  topUpMinSpotVsStrikePct?: number;
  /** UI: seconds; engine uses ms */
  topUpCooldownSec?: number;
  topUpMinCyclesSinceOpen?: number;
  /** UI: minutes; engine uses ms */
  topUpMinMinutesSinceFirstOpen?: number;
  topUpMaxCount?: number;
  topUpEdgeMultiplier?: number;
  topUpTrendMultiplier?: number;
  topUpMaxMinutesToClose?: number;
  /** Per-market only — not stored in global `configOverrides`. */
  positionSizingMode?: "edge" | "trend_spread";
  /** Per-market only — not stored in global `configOverrides`. */
  positionSizingTrendWeight?: number;
  /** Per-market only — not stored in global `configOverrides`. */
  positionSizingSpreadRef?: number;
  /** Directional: chosen leg implied ask lower bound (`MOMENTUM_MIN_ENTRY_IMPLIED_ASK`). */
  minEntryImpliedAsk?: number;
  /** Directional: chosen leg implied ask upper bound (`MOMENTUM_MAX_ENTRY_IMPLIED_ASK`). */
  maxEntryImpliedAsk?: number;
  /** Cheap-entry band upper bound; 0 = off (`MOMENTUM_CHEAP_ENTRY_MAX_IMPLIED_ASK`). */
  cheapEntryMaxImpliedAsk?: number;
  cheapEntryMinEdgeMultiplier?: number;
  cheapEntryMinTrendStrengthMultiplier?: number;
}

export interface RiskOverrides
  extends GlobalRiskOverrides,
    ScopedRiskOverrides {}

/**
 * Entry guard / momentum gate fields — **per-market only** in Firestore (`configOverridesByMarket`).
 * Global `configOverrides` must not store these; see `stripEntryGuardKeysFromGlobalOverrides`.
 */
export const ENTRY_GUARD_OVERRIDE_FIELD_NAMES = [
  "minStrikeDistancePct",
  "maxSpread",
  "maxDirectionalSpread",
  "minDisplacement",
  "minTrendStrength",
  "volumeMinTrendForEntry",
] as const satisfies ReadonlyArray<keyof ScopedRiskOverrides>;

/** Global-only RSI exhaustion knobs (must not persist under per-market scope). */
export const RSI_EXHAUSTION_GATE_OVERRIDE_FIELD_NAMES = [
  "rsiExhaustionGateEnabled",
  "rsiExhaustionMaxEntry15mYes",
] as const satisfies ReadonlyArray<keyof GlobalRiskOverrides>;

/** Per-market only — global dashboard must not persist these. */
export const POSITION_SIZING_OVERRIDE_FIELD_NAMES = [
  "positionSizingMode",
  "positionSizingTrendWeight",
  "positionSizingSpreadRef",
] as const satisfies ReadonlyArray<keyof ScopedRiskOverrides>;

const SCOPED_ONLY_GLOBAL_STRIP_FIELD_NAMES = [
  ...ENTRY_GUARD_OVERRIDE_FIELD_NAMES,
  ...POSITION_SIZING_OVERRIDE_FIELD_NAMES,
] as const;

export function stripEntryGuardKeysFromGlobalOverrides(
  overrides: RiskOverrides,
): RiskOverrides {
  const o = { ...overrides } as Record<string, unknown>;
  for (const k of SCOPED_ONLY_GLOBAL_STRIP_FIELD_NAMES) {
    delete o[k];
  }
  return o as RiskOverrides;
}

export type MarketScope =
  | "KXBTC"
  | "KXETH"
  | "KXSOL"
  | "KXXRP"
  | "KXDOGE"
  | "KXBNB"
  | "KXHYPE";

export type RiskOverridesByMarket = Partial<Record<MarketScope, ScopedRiskOverrides>>;

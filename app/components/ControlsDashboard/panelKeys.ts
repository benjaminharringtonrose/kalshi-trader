/** Key groups for dirty detection and section saves (mirrors ControlDef groups). */

export const CASH_LIMIT_KEYS = [
  "maxPositionSize",
  "dailyLossLimit",
  "totalCapitalLimit",
] as const;

export const POSITION_LIMIT_KEYS = ["maxOpenPositions"] as const;

/** Entry timing only; scanner horizon is fixed via `FIFTEEN_MINUTE_SCANNER_DEFAULTS`. */
export const TIME_WINDOW_KEYS = [
  "minMinutesAfterOpen",
  "minMinutesBeforeClose",
  "maxMinutesToClose",
] as const;

export const ENTRY_GUARD_KEYS = [
  "minStrikeDistancePct",
  "autoStrikeDistanceAtrMultiple",
  "maxSpread",
  "maxDirectionalSpread",
  "minDisplacement",
  "minTrendStrength",
  "volumeMinTrendForEntry",
  "rsiExhaustionMaxEntry15mYes",
] as const;

export const ENTRY_PRICE_KEYS = [
  "minEntryImpliedAsk",
  "maxEntryImpliedAsk",
  "cheapEntryMaxImpliedAsk",
  "cheapEntryMinEdgeMultiplier",
  "cheapEntryMinTrendStrengthMultiplier",
] as const;

export const POSITION_SIZING_SLIDER_KEYS = [
  "positionSizingTrendWeight",
  "positionSizingSpreadRef",
] as const;

export const HIGH_EDGE_DEFER_SLIDER_KEYS = [
  "highEdgeDeferMinEdgePct",
  "highEdgeDeferMaxMarketAgeMinutes",
  "highEdgeDeferMinSpread",
  "highEdgeDeferThinHistoryExtraSnapshots",
] as const;

export const TOP_UP_KEYS = [
  "topUpCooldownSec",
  "topUpMinCyclesSinceOpen",
  "topUpMinMinutesSinceFirstOpen",
  "topUpMaxMinutesToClose",
  "topUpMaxCount",
  "topUpEdgeMultiplier",
  "topUpTrendMultiplier",
  "topUpMinSpotVsStrikePct",
] as const;

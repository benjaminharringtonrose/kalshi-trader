export type SectionKey =
  | "cashLimits"
  | "lossStreak"
  | "aiModel"
  | "positionLimits"
  | "timeWindows"
  | "disabledHours"
  | "entryGuards"
  | "impliedAsk"
  | "positionSizing"
  | "highEdgeDefer"
  | "rsiExhaustionGate"
  | "scanMarkets"
  | "positionRules"
  | "topUp"
  | "stopLoss"
  | "earlyTp"
  | "earlyCl"
  | "notifications";

export type DashboardScope =
  | "global"
  | "KXBTC"
  | "KXETH"
  | "KXSOL"
  | "KXXRP"
  | "KXDOGE"
  | "KXBNB"
  | "KXHYPE";

export interface ControlDef {
  key:
    | "maxPositionSize"
    | "maxOpenPositions"
    | "dailyLossLimit"
    | "totalCapitalLimit"
    | "minMinutesAfterOpen"
    | "minMinutesBeforeClose"
    | "maxMinutesToClose"
    | "minStrikeDistancePct"
    | "maxSpread"
    | "maxDirectionalSpread"
    | "minDisplacement"
    | "minTrendStrength"
    | "volumeMinTrendForEntry"
    | "rsiExhaustionMaxEntry15mYes"
    | "topUpCooldownSec"
    | "topUpMinCyclesSinceOpen"
    | "topUpMinMinutesSinceFirstOpen"
    | "topUpMaxMinutesToClose"
    | "topUpMaxCount"
    | "topUpEdgeMultiplier"
    | "topUpTrendMultiplier"
    | "topUpMinSpotVsStrikePct"
    | "earlyTakeProfitPrice"
    | "earlyTakeProfitMinMinutesLeft"
    | "earlyTakeProfitMaxSpotDistancePct"
    | "earlyCutLossPrice"
    | "earlyCutLossMinMinutesLeft"
    | "stopLossPct"
    | "stopLossSpotProximityPct"
    | "highEdgeDeferMinEdgePct"
    | "highEdgeDeferMaxMarketAgeMinutes"
    | "highEdgeDeferMinSpread"
    | "highEdgeDeferThinHistoryExtraSnapshots"
    | "positionSizingTrendWeight"
    | "positionSizingSpreadRef"
    | "minEntryImpliedAsk"
    | "maxEntryImpliedAsk"
    | "cheapEntryMaxImpliedAsk"
    | "cheapEntryMinEdgeMultiplier"
    | "cheapEntryMinTrendStrengthMultiplier"
    | "entryHoursStrictMinStrikeDistancePct"
    | "lossStreakMinLosses"
    | "lossStreakWindowMinutes"
    | "lossStreakMaxLossAmount"
    | "lossStreakAutoResumeAfterHours"
    | "aiModelConfidenceThreshold"
    | "aiModelConfidenceLowerBound"
    | "aiModelConfidenceUpperBound"
    | "aiDecisionMultiplier"
    | "aiLossDecisionMultiplier";
  label: string;
  sublabel?: string;
  min: number;
  max: number;
  step: number;
  prefix: string;
  suffix?: string;
  decimals?: number;
}

/** Slider row metadata without a form-state key (e.g. per-asset notification thresholds). */
export type SliderControlDef = Omit<ControlDef, "key">;

import { theme } from "../../utils/theme";
import type { ControlDef, DashboardScope, SectionKey, SliderControlDef } from "./types";

export const MAX_LOSS_STREAK_AUTO_RESUME_HOURS = 12;

/** Align with app theme — single palette for controls UI. */
export const C_ACCENT = theme.accent;
export const C_ACCENT_DIM = theme.accentDim;
export const C_SURFACE = theme.panel;
export const C_SURFACE_ELEVATED = theme.card;
export const C_BORDER = theme.border;
export const C_BORDER_STRONG = theme.borderStrong;
export const C_ACCENT_MUTED = theme.accentMutedBgAlt;
export const C_TRACK = theme.progressTrack;
export const C_OVERLAY = theme.overlayMedium;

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
  "maxSpread",
  "maxDirectionalSpread",
  "minDisplacement",
  "minTrendStrength",
  "volumeMinTrendForEntry",
] as const;

export const RSI_EXHAUSTION_GATE_KEYS = [
  "rsiExhaustionGateEnabled",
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

export const POSITION_SIZING_OVERRIDE_KEYS = [
  "positionSizingMode",
  ...POSITION_SIZING_SLIDER_KEYS,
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

export const POSITION_SIZING_MODE_OPTIONS = [
  { mode: "edge" as const, label: "Edge (legacy)" },
  { mode: "trend_spread" as const, label: "Trend + spread" },
] as const;

export const LOSS_STREAK_SLIDER_KEYS = [
  "lossStreakMinLosses",
  "lossStreakWindowMinutes",
  "lossStreakMaxLossAmount",
  "lossStreakAutoResumeAfterHours",
] as const;

export const DASHBOARD_SCOPE_OPTIONS: Array<{
  scope: DashboardScope;
  label: string;
}> = [
  { scope: "global", label: "GLOBAL" },
  { scope: "KXBTC", label: "BTC" },
  { scope: "KXETH", label: "ETH" },
  { scope: "KXSOL", label: "SOL" },
  { scope: "KXXRP", label: "XRP" },
  { scope: "KXDOGE", label: "DOGE" },
  { scope: "KXBNB", label: "BNB" },
  { scope: "KXHYPE", label: "HYPE" },
];

export const INITIAL_SECTIONS_OPEN: Record<SectionKey, boolean> = {
  cashLimits: false,
  lossStreak: false,
  aiModel: false,
  positionLimits: false,
  timeWindows: false,
  disabledHours: false,
  entryGuards: false,
  impliedAsk: false,
  positionSizing: false,
  highEdgeDefer: false,
  rsiExhaustionGate: false,
  scanMarkets: false,
  positionRules: false,
  topUp: false,
  stopLoss: false,
  earlyTp: false,
  earlyCl: false,
  notifications: false,
};

export const RISK_CONTROLS: ControlDef[] = [
  {
    key: "maxPositionSize",
    label: "Max Position Size",
    min: 5,
    max: 500,
    step: 5,
    prefix: "$",
  },
  {
    key: "maxOpenPositions",
    label: "Max Open Positions",
    min: 1,
    max: 20,
    step: 1,
    prefix: "",
  },
  {
    key: "dailyLossLimit",
    label: "Daily Loss Limit",
    min: 10,
    max: 5000,
    step: 10,
    prefix: "$",
  },
  {
    key: "totalCapitalLimit",
    label: "Total Capital Limit",
    min: 50,
    max: 5000,
    step: 25,
    prefix: "$",
  },
  {
    key: "lossStreakMinLosses",
    label: "Min losing trades",
    sublabel: "Pause when this many settled losses occur inside the window.",
    min: 1,
    max: 20,
    step: 1,
    prefix: "",
  },
  {
    key: "lossStreakWindowMinutes",
    label: "Rolling window",
    min: 5,
    max: 1440,
    step: 5,
    prefix: "",
    suffix: " min",
  },
  {
    key: "lossStreakMaxLossAmount",
    label: "Max rolling loss",
    sublabel: "Pause when cumulative losses in the window reach this amount.",
    min: 5,
    max: 1000,
    step: 5,
    prefix: "$",
  },
  {
    key: "lossStreakAutoResumeAfterHours",
    label: "Auto-resume after",
    sublabel:
      "If paused by loss-streak only, resume after this many hours (0 = off). Respects entry-hour rules.",
    min: 0,
    max: MAX_LOSS_STREAK_AUTO_RESUME_HOURS,
    step: 1,
    prefix: "",
    suffix: " h",
  },
  {
    key: "aiModelConfidenceThreshold",
    label: "Decision threshold",
    sublabel:
      "Inside decision bounds, predictions at or above this win-probability are treated as WIN.",
    min: 0.01,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "aiModelConfidenceLowerBound",
    label: "Decision lower bound",
    sublabel:
      "Predictions at or below this win-probability are labeled LOSS. Global only.",
    min: 0.01,
    max: 0.98,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "aiModelConfidenceUpperBound",
    label: "Decision upper bound",
    sublabel:
      "Predictions at or above this win-probability are labeled WIN and can pass AI gating. Global only.",
    min: 0.02,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "aiDecisionMultiplier",
    label: "Win decision size multiplier",
    sublabel:
      "Scales contracts when the model predicts an in-band win (1× = off). Respects depth, max size, and risk.",
    min: 0.25,
    max: 3,
    step: 0.05,
    prefix: "",
    suffix: "×",
    decimals: 2,
  },
  {
    key: "aiLossDecisionMultiplier",
    label: "Loss decision size multiplier",
    sublabel:
      "Scales contracts when the model predicts an in-band loss (1× = off). Use 0.5× to halve size instead of blocking.",
    min: 0.25,
    max: 3,
    step: 0.05,
    prefix: "",
    suffix: "×",
    decimals: 2,
  },
  {
    key: "minMinutesAfterOpen",
    label: "Min minutes after open",
    sublabel: "Wait after the 15m period opens before allowing entry.",
    min: 0,
    max: 14,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "minMinutesBeforeClose",
    label: "Min minutes before close",
    sublabel:
      "Skip entry when fewer than this many minutes remain. Use 0 to allow entries until close.",
    min: 0,
    max: 14,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "maxMinutesToClose",
    label: "Max minutes to close",
    sublabel: "Only enter when at most this many minutes remain (15m window).",
    min: 1,
    max: 15,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "minStrikeDistancePct",
    label: "Min Strike Distance",
    sublabel:
      "Require spot to be this far past strike in trade direction before entry.",
    min: 0,
    max: 1,
    step: 0.01,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
  {
    key: "entryHoursStrictMinStrikeDistancePct",
    label: "Strict Min Strike Distance",
    sublabel:
      "When strict mode is enabled for toggled ET hours, effective min strike distance becomes max(base, this).",
    min: 0,
    max: 2,
    step: 0.05,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
  {
    key: "maxSpread",
    label: "Max Spread (combined)",
    sublabel:
      "Used when max directional spread is 0: blocks when combined YES+NO implied spread is too wide.",
    min: 0,
    max: 0.6,
    step: 0.005,
    prefix: "",
    decimals: 3,
  },
  {
    key: "maxDirectionalSpread",
    label: "Max Directional Spread",
    sublabel:
      "If > 0, entry uses one-sided spread (implied ask − best bid on the leg you buy) instead of combined max spread. Set 0 for legacy combined-only mode.",
    min: 0,
    max: 0.25,
    step: 0.005,
    prefix: "",
    decimals: 3,
  },
  {
    key: "minDisplacement",
    label: "Min Displacement",
    sublabel:
      "Require minimum net move across recent snapshots to validate momentum.",
    min: 0,
    max: 0.05,
    step: 0.001,
    prefix: "",
    decimals: 3,
  },
  {
    key: "minTrendStrength",
    label: "Min Trend Strength",
    sublabel:
      "Require implied YES up/down strength to be at least this (0–1) before entry.",
    min: 0,
    max: 1,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "volumeMinTrendForEntry",
    label: "Min volume trend (Coinbase)",
    sublabel:
      "Recent 3m vs prior 3m spot volume ratio; entries skip when below this. 0 = off.",
    min: 0,
    max: 3,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "minEntryImpliedAsk",
    label: "Min entry implied ask",
    sublabel:
      "Directional: chosen leg implied ask must be at least this (upper band below).",
    min: 0.01,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "maxEntryImpliedAsk",
    label: "Max entry implied ask",
    sublabel:
      "Directional: chosen leg implied ask must be at most this (cheap band uses separate caps).",
    min: 0.01,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "cheapEntryMaxImpliedAsk",
    label: "Cheap entry max implied ask",
    sublabel:
      "Below this (and ≥ min entry) requires higher edge and trend; 0 = off.",
    min: 0,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "cheapEntryMinEdgeMultiplier",
    label: "Cheap entry edge multiplier",
    sublabel:
      "When in cheap band, min edge is minEdgePct × this (vs global min edge).",
    min: 0.01,
    max: 5,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "cheapEntryMinTrendStrengthMultiplier",
    label: "Cheap entry trend multiplier",
    sublabel: "When in cheap band, min trend strength is base × this.",
    min: 1,
    max: 3,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "positionSizingTrendWeight",
    label: "Trend vs spread weight",
    sublabel:
      "In Trend+spread mode: blend weight on trend strength (rest is inverse combined spread).",
    min: 0,
    max: 1,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "positionSizingSpreadRef",
    label: "Spread ref (maxSpread=0)",
    sublabel:
      "When Max Spread is 0, normalizes combined spread for sizing (tighter book → larger size).",
    min: 0.02,
    max: 0.5,
    step: 0.01,
    prefix: "",
    decimals: 3,
  },
];

export const RISK_CONTROL_MAP = new Map(
  RISK_CONTROLS.map((def) => [def.key, def]),
);

export const ET_HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h);

export const NOTIFICATIONS_MIN_MOVE_DEF: SliderControlDef = {
  label: "Min move %",
  sublabel:
    "Absolute Coinbase spot % change over the alert window required to send a push.",
  min: 0.05,
  max: 10,
  step: 0.01,
  prefix: "",
  suffix: "%",
  decimals: 2,
};

export const RSI_EXHAUSTION_GATE_CONTROLS: ControlDef[] = [
  {
    key: "rsiExhaustionMaxEntry15mYes",
    label: "15m YES RSI cap",
    sublabel:
      "On 15m crypto YES only: block when Coinbase RSI is above this. Non-15m YES uses env cap (78). 0 = off. Only applies when the gate above is enabled.",
    min: 0,
    max: 95,
    step: 1,
    prefix: "",
    decimals: 0,
  },
];

export const HIGH_EDGE_DEFER_CONTROLS: ControlDef[] = [
  {
    key: "highEdgeDeferMinEdgePct",
    label: "Min Edge To Defer",
    min: 0,
    max: 80,
    step: 1,
    prefix: "",
    suffix: "%",
  },
  {
    key: "highEdgeDeferMaxMarketAgeMinutes",
    label: "Only If Open < (min)",
    min: 0,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "highEdgeDeferMinSpread",
    label: "Wide Spread If ≥",
    min: 0,
    max: 0.25,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "highEdgeDeferThinHistoryExtraSnapshots",
    label: "Thin History Buffer",
    min: 0,
    max: 15,
    step: 1,
    prefix: "",
    suffix: " snaps",
  },
];

export const EARLY_TP_CONTROLS: ControlDef[] = [
  {
    key: "earlyTakeProfitPrice",
    label: "Bid Threshold",
    min: 0.8,
    max: 0.99,
    step: 0.01,
    prefix: "$",
    decimals: 2,
  },
  {
    key: "earlyTakeProfitMinMinutesLeft",
    label: "Min Minutes Left",
    min: 1,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "earlyTakeProfitMaxSpotDistancePct",
    label: "Max Spot Distance",
    min: 0.01,
    max: 1.0,
    step: 0.01,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
];

export const STOP_LOSS_CONTROLS: ControlDef[] = [
  {
    key: "stopLossPct",
    label: "Stop Loss (ROI %)",
    min: 0,
    max: 50,
    step: 1,
    prefix: "",
    suffix: "%",
  },
  {
    key: "stopLossSpotProximityPct",
    label: "SL Spot Proximity",
    min: 0,
    max: 2,
    step: 0.05,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
];

export const TOP_UP_CONTROLS: ControlDef[] = [
  {
    key: "topUpCooldownSec",
    label: "Cooldown Between Top-Ups",
    min: 0,
    max: 600,
    step: 5,
    prefix: "",
    suffix: " s",
  },
  {
    key: "topUpMinCyclesSinceOpen",
    label: "Min Cycles Since Open",
    min: 0,
    max: 50,
    step: 1,
    prefix: "",
  },
  {
    key: "topUpMinMinutesSinceFirstOpen",
    label: "Min Minutes Since First Open",
    min: 0,
    max: 60,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "topUpMaxMinutesToClose",
    label: "Top-Up Only Within (min to close)",
    min: 0,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "topUpMaxCount",
    label: "Max Top-Ups / Position",
    min: 0,
    max: 10,
    step: 1,
    prefix: "",
  },
  {
    key: "topUpEdgeMultiplier",
    label: "Edge Multiplier",
    min: 1,
    max: 3,
    step: 0.05,
    prefix: "",
    suffix: "×",
    decimals: 2,
  },
  {
    key: "topUpTrendMultiplier",
    label: "Trend Multiplier",
    min: 1,
    max: 3,
    step: 0.05,
    prefix: "",
    suffix: "×",
    decimals: 2,
  },
  {
    key: "topUpMinSpotVsStrikePct",
    label: "Min % From Strike",
    min: 0,
    max: 2,
    step: 0.05,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
];

export const EARLY_CL_CONTROLS: ControlDef[] = [
  {
    key: "earlyCutLossPrice",
    label: "Bid Threshold",
    min: 0.01,
    max: 0.2,
    step: 0.01,
    prefix: "$",
    decimals: 2,
  },
  {
    key: "earlyCutLossMinMinutesLeft",
    label: "Min Minutes Left",
    min: 1,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
];

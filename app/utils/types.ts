export type BotState = "running" | "paused" | "error";

export interface StrategyInfo {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

export interface RuntimeConfig {
  scanIntervalMs: number;
  minEdgePct: number;
  minVolume: number;
  shortTermMaxCloseHours: number;
  shortTermMinCloseMinutes: number;
  minMinutesAfterOpen: number;
  coinFlipMaxMidDeviation: number;
  minMinutesBeforeClose: number;
  maxMinutesToClose: number;
  /** ET clock hours (0-23) where new entries are disabled. */
  disabledEntryHoursEt?: number[];
  entryHoursStrictModeEnabled?: boolean;
  entryHoursStrictMinStrikeDistancePct?: number;
  minEntryImpliedAsk?: number;
  maxEntryImpliedAsk?: number;
  cheapEntryMaxImpliedAsk?: number;
  cheapEntryMinEdgeMultiplier?: number;
  cheapEntryMinTrendStrengthMultiplier?: number;
  maxPositionSize: number;
  maxOpenPositions: number;
  dailyLossLimit: number;
  totalCapitalLimit: number;
  /** Pause after N losing settled trades within a rolling window (global). */
  lossStreakPauseEnabled?: boolean;
  lossStreakMinLosses?: number;
  lossStreakWindowMinutes?: number;
  lossStreakMaxLossAmount?: number;
  /** Resume after this many hours when paused by loss-streak rule (0 = off). Global only. */
  lossStreakAutoResumeAfterHours?: number;
  paperTrade: boolean;
  minStrikeDistancePct: number;

  positionSizingMode?: "edge" | "trend_spread";
  positionSizingTrendWeight?: number;
  positionSizingSpreadRef?: number;
  maxSpread: number;
  /** 0 = use combined spread only; > 0 = gate on chosen leg (ask − bid). */
  maxDirectionalSpread?: number;
  minDisplacement: number;
  /** Minimum up/down strength (0–1) from implied YES trend to allow entry. */
  minTrendStrength?: number;
  /** Coinbase 3m/3m volume ratio gate; 0 = off (`MOMENTUM_VOLUME_MIN_TREND_FOR_ENTRY`). */
  volumeMinTrendForEntry?: number;
  /** Global-only: block entries when Coinbase RSI is exhausted on the entry side. */
  rsiExhaustionGateEnabled?: boolean;
  /** YES RSI cap on 15m crypto only; global-only (`MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY_15M_YES`). */
  rsiExhaustionMaxEntry15mYes?: number;
  topUpEnabled: boolean;
  topUpMinSpotVsStrikePct: number;
  topUpCooldownSec: number;
  topUpMinCyclesSinceOpen: number;
  topUpMinMinutesSinceFirstOpen: number;
  topUpMaxCount: number;
  topUpEdgeMultiplier: number;
  topUpTrendMultiplier: number;
  topUpMaxMinutesToClose: number;
  earlyTakeProfitEnabled: boolean;
  earlyTakeProfitPrice: number;
  earlyTakeProfitMinMinutesLeft: number;
  earlyTakeProfitMaxSpotDistancePct: number;
  earlyCutLossEnabled: boolean;
  earlyCutLossPrice: number;
  earlyCutLossMinMinutesLeft: number;
  exitMonitorEnabled: boolean;
  stopLossPct: number;
  stopLossSpotProximityPct: number;
  /** Crypto series/event prefixes included when fetching markets (optional until next engine write). */
  cryptoEventPrefixes?: string[];
  /** When true, may defer high-edge entries in the first minutes after market open. */
  highEdgeDeferEnabled?: boolean;
  dualLegEdgeSelectionEnabled?: boolean;
  highEdgeDeferMinEdgePct?: number;
  highEdgeDeferMaxMarketAgeMinutes?: number;
  highEdgeDeferMinSpread?: number;
  highEdgeDeferThinHistoryExtraSnapshots?: number;
  /** @deprecated Use `aiModelBlockInBandLosses`. */
  aiModelEnabled?: boolean;
  aiModelBlockInBandLosses?: boolean;
  aiModelConfidenceThreshold?: number;
  aiModelConfidenceLowerBound?: number;
  aiModelConfidenceUpperBound?: number;
  aiDecisionMultiplier?: number;
  aiLossDecisionMultiplier?: number;
  spotMovePushEnabled?: boolean;
  /** @deprecated Use `spotMovePushMinMovePctByPrefix`. */
  spotMovePushMinMovePct?: number;
  spotMovePushMinMovePctByPrefix?: Record<string, number>;
  spotMovePushWatchPrefixes?: string[];
  perMarketOverrides?: Record<string, Partial<RuntimeConfig>>;
}

export interface BotStatus {
  paused: boolean;
  /** Server set: paused automatically during hard-blocked entry hours (idle path still runs). */
  pausedByEntryHours?: boolean;
  scanCount: number;
  lastScanAt: string | null;
  startedAt: string;
  paperBalance: number | null;
  /** When set by `toggle_paper`, overrides env-backed `config.paperTrade` for UI + engine. */
  paperTradeOverride?: boolean;
  enabledStrategies?: string[];
  dailyNetRealizedPnl: number;
  lastResetDate: string;
}

export interface RiskStatus {
  dailyNetRealizedPnl: number;
  dailyLossUsed: number;
  dailyLossLimit: number;
  openPositions: number;
  maxOpenPositions: number;
  capitalDeployed: number;
  totalCapitalLimit: number;
  paperBalance: number | null;
  kalshiBalance: number | null;
}

export interface AiModelRunSummary {
  runId: string;
  modelVersion: string;
  modelStoragePrefix: string;
  source: "manual" | "scheduled";
  trainedAt: string;
  sequenceLength: number;
  features: string[];
  trainSamples: number;
  valSamples: number;
  settledTradesUsed: number;
  classBalanceWinRate: number;
  valLoss: number;
  valAccuracy: number;
  valAuc: number;
  valPrecision: number;
  valRecall: number;
  valSpecificity?: number;
  valBalancedAccuracy?: number;
  valPrAucLoss?: number;
  valBrier?: number;
  valFpFnWeightedLoss?: number;
  /** @deprecated Use `valFpFnWeightedLoss`. */
  valFnPnlWeightedLoss?: number;
  /** @deprecated Use `valFpFnWeightedLoss`. */
  valFnPnlWeightedCost?: number;
  valTpTnAmount?: number;
  /** @deprecated Use `valTpTnAmount`. */
  valTpPnlAmount?: number;
  valTrustPnl?: number;
  calibrationTemperature?: number;
  deadzoneExcludedCount?: number;
  checkpointSelectionEpoch?: number;
  valMetricsHoldoutBrier?: number;
  recommendedValThreshold?: number;
  recommendedValTrustPnl?: number;
  valThresholdSweepJson?: string;
  valReliabilityBucketsJson?: string;
  valInBoundsSweepSamples?: number;
  trainingSeed?: number;
  tensorflowBackend?: string;
  trainingDataSources?: {
    trainingSyntheticJsonl: string;
    trainingSyntheticMaxRows: number | null;
    syntheticPathUsed: string | null;
    syntheticCapped: boolean;
    realSettledCount: number;
    syntheticCount: number;
    mergedSettledCount: number;
    externalTradesExcluded: number;
  };
}

export interface AiModelStatus {
  enabled: boolean;
  latest: AiModelRunSummary | null;
  lastError?: string | null;
}

/** Callable `commandHandler` response for `ai_preview_strike`. */
export type AiStrikePreviewResult =
  | {
      ok: true;
      strikePrice: number;
      spotPrice: number;
      entrySpotVsStrikePct: number;
      spotFetchedAt: string;
      sequenceTradesUsed: number;
      sequenceLengthRequired: number;
      prediction: {
        aiPredWinProb: number;
        aiPredConfidence: number;
        aiPredLabel: "win" | "loss";
        aiModelVersion: string;
        aiPredAt: string;
      };
      confidenceThreshold: number;
      confidenceLowerBound: number;
      confidenceUpperBound: number;
    }
  | { ok: false; error: string };

export interface ScannedMarket {
  ticker: string;
  title: string;
  volume: number;
  closeTs: number;
  bestYesBid: number;
  bestNoBid: number;
  impliedYesAsk: number;
  impliedNoAsk: number;
  rawCost: number;
  edgePct: number;
  hasSignal: boolean;
}

export type TradeSide = "yes" | "no" | "both";

export interface Signal {
  ticker: string;
  title: string;
  bestYesBidPrice: number;
  bestNoBidPrice: number;
  impliedYesAsk: number;
  impliedNoAsk: number;
  takerFeeYes: number;
  takerFeeNo: number;
  totalCostPerContract: number;
  edgePct: number;
  yesDepth: number;
  noDepth: number;
  volume: number;
  detectedAt: string;
  marketCloseAt?: string;
  strategy?: string;
  side?: TradeSide;
  entryReason?: string;
  suggestedPositionSize?: number;
  sizingStrength?: number;
  entryTrendUpStrength?: number;
  entryTrendDownStrength?: number;
  combinedSpreadAtEntry?: number;
  directionalSpreadAtEntry?: number;
  entryTrendDisplacement?: number;
  entryTrendVolatility?: number;
  entrySpotVsStrikePct?: number;
  entryRsi?: number;
  entrySpotMomentumPct?: number;
  aiPredWinProb?: number;
  aiPredConfidence?: number;
  aiPredLabel?: "win" | "loss";
  aiModelVersion?: string;
  aiPredAt?: string;
}

export interface TradeRecord {
  id: string;
  ticker: string;
  title: string;
  strategy?: string;
  entryReason?: string;
  yesOrderId: string;
  noOrderId: string;
  yesPrice: number;
  noPrice: number;
  yesContracts: number;
  noContracts: number;
  totalCost: number;
  totalFees: number;
  edgePct: number;
  status: "open" | "settled" | "failed" | "partial" | "pending";
  pnl: number | null;
  settledAt: string | null;
  marketCloseAt: string | null;
  createdAt: string;
  /** True when the trade was placed in paper mode. Missing on legacy trades. */
  paperTrade?: boolean;
  /** True when synced from Kalshi account fills import. */
  external?: boolean;
  /** Paper reset archived — hidden in UI; kept in Firestore for model training. */
  archived?: boolean;
  archivedAt?: string;
  aiPredWinProb?: number;
  aiPredConfidence?: number;
  aiPredLabel?: "win" | "loss";
  aiModelVersion?: string;
  aiPredAt?: string;
  /** True when AI gate was enabled and a prediction was used to make the entry decision. */
  aiDecisionUsed?: boolean;
  /** True when AI decision multiplier was > 1 on an in-band predicted win. */
  aiDecisionMultiplierApplied?: boolean;
  aiLossDecisionMultiplierApplied?: boolean;
  combinedSpreadAtEntry?: number;
  directionalSpreadAtEntry?: number;
  entryTrendDisplacement?: number;
  entryTrendVolatility?: number;
  entrySpotVsStrikePct?: number;
  entryRsi?: number;
  entrySpotMomentumPct?: number;
  yesDepthAtEntry?: number;
  noDepthAtEntry?: number;
  volumeAtEntry?: number;
  sizingStrength?: number;
  entryTrendUpStrength?: number;
  entryTrendDownStrength?: number;
}

export interface OpenPosition {
  ticker: string;
  title: string;
  yesOrderId: string;
  noOrderId: string;
  yesClientOrderId: string;
  noClientOrderId: string;
  yesPrice: number;
  noPrice: number;
  yesContracts: number;
  noContracts: number;
  totalCost: number;
  openedAt: string;
}

export interface Alert {
  id: string;
  severity: "info" | "warning" | "error" | "success";
  message: string;
  timestamp: string;
}

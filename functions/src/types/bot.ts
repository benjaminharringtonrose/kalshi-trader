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
  coinFlipMaxMidDeviation: number;
  minMinutesBeforeClose: number;
  maxMinutesToClose: number;
  /** Directional entry band + cheap-entry tuning (effective global values). */
  minEntryImpliedAsk?: number;
  maxEntryImpliedAsk?: number;
  cheapEntryMaxImpliedAsk?: number;
  cheapEntryMinEdgeMultiplier?: number;
  cheapEntryMinTrendStrengthMultiplier?: number;
  maxPositionSize: number;
  maxOpenPositions: number;
  dailyLossLimit: number;
  totalCapitalLimit: number;
  /** Rolling loss-streak auto-pause (global). */
  lossStreakPauseEnabled?: boolean;
  lossStreakMinLosses?: number;
  lossStreakWindowMinutes?: number;
  lossStreakMaxLossAmount?: number;
  /**
   * After a loss-streak auto-pause, resume the bot when this many hours have elapsed (0 = off).
   * Global only.
   */
  lossStreakAutoResumeAfterHours?: number;
  minMinutesAfterOpen: number;
  paperTrade: boolean;
  /** ET clock hours (0-23) where new entries are disabled. */
  disabledEntryHoursEt?: number[];
  entryHoursStrictModeEnabled?: boolean;
  entryHoursStrictMinStrikeDistancePct?: number;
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
  /** Coinbase volume trend gate for entry (recent/prior 3m); 0 = off. */
  volumeMinTrendForEntry?: number;
  /** Global-only: block entries when Coinbase RSI is exhausted on the entry side. */
  rsiExhaustionGateEnabled?: boolean;
  /** YES RSI cap on 15m crypto; global-only (see RSI exhaustion gate). */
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
  cryptoEventPrefixes?: string[];
  /** Defer one cycle on very high edge early in market life (see momentum high-edge defer). */
  highEdgeDeferEnabled?: boolean;
  dualLegEdgeSelectionEnabled?: boolean;
  /** Min model edge (%) to qualify for deferral; 0 disables the edge gate. */
  highEdgeDeferMinEdgePct?: number;
  /** Only defer when minutes since open is strictly below this. */
  highEdgeDeferMaxMarketAgeMinutes?: number;
  /** Combined YES+NO spread threshold (“wide book”). */
  highEdgeDeferMinSpread?: number;
  /** Thin history if snapshots ≤ minSnapshots + this. */
  highEdgeDeferThinHistoryExtraSnapshots?: number;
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
  /** Global-only: multiplies size when the model predicts an in-band win. */
  aiDecisionMultiplier?: number;
  aiLossDecisionMultiplier?: number;
  /** Global-only: Coinbase spot-move Expo push alerts. */
  spotMovePushEnabled?: boolean;
  /** @deprecated Use `spotMovePushMinMovePctByPrefix`. */
  spotMovePushMinMovePct?: number;
  /** Global-only: per-asset min move % thresholds for spot-move pushes. */
  spotMovePushMinMovePctByPrefix?: Record<string, number>;
  /** Global-only: Kalshi prefixes watched for spot-move pushes. */
  spotMovePushWatchPrefixes?: string[];
  /** Market-specific dashboard overrides keyed by market prefix. */
  perMarketOverrides?: Record<string, Partial<RuntimeConfig>>;
}

export interface BotStatus {
  state: BotState;
  uptime: number;
  scanCount: number;
  lastScanAt: string | null;
  startedAt: string;
  paperMode: boolean;
  paperBalance: number | null;
  strategies: StrategyInfo[];
  runtimeConfig: RuntimeConfig;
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
  /** Profitable trades relabeled to loss under `block_entry` label mode. */
  blockLabelWinToLossCount?: number;
  /** Training-only: sequences excluded by `AI_MODEL_TRAIN_IN_BAND_ONLY`. */
  inBandSequenceExcludedCount?: number;
  /** Settled trades with stored entry `aiPredWinProb` when training ran. */
  tradesWithStoredAiScore?: number;
  /** Epoch (1-based) whose weights were restored (loss objective or val_loss fallback). */
  checkpointSelectionEpoch?: number;
  /** Brier score on the metrics holdout slice after calib-split temperature fit. */
  valMetricsHoldoutBrier?: number;
  /** Best threshold by Trust P&L on in-bounds val metrics holdout (0.05-spaced sweep from lower bound through 0.95). */
  recommendedValThreshold?: number;
  recommendedValTrustPnl?: number;
  /** JSON array of `ThresholdSweepRowVal` from val metrics holdout (in-bounds). */
  valThresholdSweepJson?: string;
  /** JSON array of reliability bucket rows (metrics holdout). */
  valReliabilityBucketsJson?: string;
  /** Count of in-bounds rows used for threshold sweep. */
  valInBoundsSweepSamples?: number;
  /** Manual/CLI seed when `train-gru --random` supplied one for this run. */
  trainingSeed?: number;
  /** TensorFlow backend used during fit (`tfjs-node` or `tfjs`). */
  tensorflowBackend?: string;
  /** Firestore + synthetic JSONL merge stats for this training pass. */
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

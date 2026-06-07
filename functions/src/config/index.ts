import { FIFTEEN_MINUTE_SCANNER_DEFAULTS } from "../constants/fifteenMinuteScanner";
import { parseGruLabelMode } from "../ml/gru-labels";

function requireEnv(key: string): string {
  const val = process.env[key];
  if (!val) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return val;
}

function optionalEnv(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

function optionalBool(key: string, fallback: boolean): boolean {
  const raw = process.env[key];
  if (!raw) return fallback;
  return raw.toLowerCase() === "true" || raw === "1";
}

function optionalNum(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (Number.isNaN(parsed)) {
    throw new Error(
      `Environment variable ${key} must be a number, got: ${raw}`,
    );
  }
  return parsed;
}

function optionalCommaList(key: string, fallback: string[]): string[] {
  const raw = process.env[key];
  if (!raw?.trim()) return fallback;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeHoursEt(hours: number[]): number[] {
  return [...new Set(hours)]
    .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23)
    .sort((a, b) => a - b);
}

function optionalPositionSizingMode(
  key: string,
  fallback: "edge" | "trend_spread",
): "edge" | "trend_spread" {
  const raw = process.env[key];
  if (!raw?.trim()) return fallback;
  const s = raw.trim().toLowerCase();
  if (s === "trend_spread" || s === "trend-spread") return "trend_spread";
  return "edge";
}

function envDefined(key: string): boolean {
  return (
    process.env[key] !== undefined && String(process.env[key]).trim() !== ""
  );
}

type Config = {
  kalshi: {
    apiKey: string;
    privateKeyPem: string | undefined;
    baseUrl: string;
  };
  risk: {
    maxPositionSize: number;
    maxOpenPositions: number;
    dailyLossLimit: number;
    totalCapitalLimit: number;
    /** Pause bot when enough losing settled trades occur within a rolling window. */
    lossStreakPauseEnabled: boolean;
    lossStreakMinLosses: number;
    lossStreakWindowMinutes: number;
    /** Pause bot when rolling losses in window reach this amount (USD). */
    lossStreakMaxLossAmount: number;
    /** After loss-streak auto-pause, resume after this many hours (0 = disabled). */
    lossStreakAutoResumeAfterHours: number;
  };
  signal: {
    minVolume: number;
    minVolume15m: number | undefined;
    shortTermMaxCloseHours: number;
    shortTermMinCloseMinutes: number;
    minMinutesAfterOpen: number;
    coinFlipMaxMidDeviation: number;
    /** Skip entries when fewer than this many minutes remain until market close. */
    minMinutesBeforeClose: number;
    /** Skip entries when more than this many minutes remain (0 = no upper bound). */
    maxMinutesToClose: number;
    /** Block new entries during these ET clock hours (0-23). */
    disabledEntryHoursEt: number[];
    /** If true, toggled ET hours are tradable but use stricter strike-distance threshold. */
    entryHoursStrictModeEnabled: boolean;
    /** Absolute strike-distance threshold (% points) applied during strict toggled ET hours. */
    entryHoursStrictMinStrikeDistancePct: number;
  };
  paperTrade: boolean;
  paperInitialBalance: number;
  exit: {
    minProfitPct: number;
    takeProfitDecliningSnapshots: number;
    trailingGivebackProfitPctPoints: number;
    trailingMinPeakProfitPct: number;
    closeDeadlineMinutes: number;
    enabled: boolean;
    stopLossPct: number;
    /** Suppress stop-loss when spot is within this % of the strike price (too close to call). 0 = off. */
    stopLossSpotProximityPct: number;
    reversalExitEnabled: boolean;
    reversalMinSnapshots: number;
    reversalTrendStrength: number;
    /** Do not exit on reversal until position has been open this long (ms). 0 = off. */
    reversalMinHoldMs: number;
    /**
     * Minimum net implied-YES move over the reversal window in the adverse direction
     * (YES held: displacement <= -this; NO held: displacement >= this). 0 = off.
     */
    reversalMinDisplacement: number;
    /** Min step size on implied YES ask to count as up/down (exit-only; stricter than entry). */
    reversalMinPriceMove: number;
    /** Enable late-game hedge: buy opposite side instead of selling when reversed near close. */
    hedgeEnabled: boolean;
    /** Only hedge when market closes within this many minutes. */
    hedgeMaxMinutesToClose: number;
    /** Multiplier on original position cost for the hedge leg (e.g. 1.5 = 50% more). */
    hedgeSizeMultiplier: number;
    /** Master switch for early take-profit rule. */
    earlyTakeProfitEnabled: boolean;
    /** Sell when best bid >= this price and spot is dangerously close to strike. */
    earlyTakeProfitPrice: number;
    /** Only trigger early take-profit when at least this many minutes remain before close. */
    earlyTakeProfitMinMinutesLeft: number;
    /** For early take-profit: spot must be within this % of the strike price. */
    earlyTakeProfitMaxSpotDistancePct: number;
    /** Master switch for early cut-loss rule. */
    earlyCutLossEnabled: boolean;
    /** Sell when best bid <= this price and spot confirms loss far from strike. */
    earlyCutLossPrice: number;
    /** Min minutes before close required to trigger early cut-loss. */
    earlyCutLossMinMinutesLeft: number;
  };
  momentum: {
    minSnapshots: number;
    minTrendStrength: number;
    minPriceMove: number;
    minEdgePct: number;
    maxEntryImpliedAsk: number;
    minEntryImpliedAsk: number;
    /**
     * Directional buy (implied ask of chosen leg) below this — but still ≥ minEntryImpliedAsk —
     * requires higher edge and trend (see cheapEntry* multipliers). 0 = off.
     */
    cheapEntryMaxImpliedAsk: number;
    /** Extra minEdgePct factor when buy price is in the cheap band (e.g. 1.5 = 50% stricter). */
    cheapEntryMinEdgeMultiplier: number;
    /** Cheap entries need trend strength ≥ minTrend × this (main path only). 1 = no extra trend bar. */
    cheapEntryMinTrendStrengthMultiplier: number;
    minCounterpartyDepth: number;
    openingSnipeEnabled: boolean;
    openingMinDominance: number;
    useLooseListingFilter: boolean;
    minListingVolume: number;
    /** Skip markets with bid-ask spread above this (e.g. 0.06 = 6¢). */
    maxSpread: number;
    /**
     * When > 0, directional entry uses one-sided spread (implied ask − best bid on chosen leg)
     * vs this cap instead of combined YES+NO spread vs `maxSpread`. 0 = use combined only (legacy).
     */
    maxDirectionalSpread: number;
    /** How much orderbook depth asymmetry shifts the probability estimate (0–1). */
    depthWeight: number;
    /** Minimum absolute net price displacement over the trend window. */
    minDisplacement: number;
    /** Per unit of trend strength, how much to shift probability estimate. */
    probBoostPerStrength: number;
    /** Minimum position size ($) for conviction-based scaling. */
    minPositionSize: number;
    /**
     * `edge`: scale size from model edgePct (legacy). `trend_spread`: blend trend strength + inverse combined spread; edge only gates via minEdge.
     */
    positionSizingMode: "edge" | "trend_spread";
    /** Weight on trend factor in `trend_spread` mode; spread weight is 1 − this. */
    positionSizingTrendWeight: number;
    /** When `maxSpread` is 0, use this as spread normalization cap for `trend_spread` sizing. */
    positionSizingSpreadRef: number;
    /** Per-asset-prefix cooldown (ms) after a loss before re-entering. */
    lossCooldownMs: number;
    /** Hard-block entries unless spot is this % past the strike in the trade direction (0 = off). */
    minStrikeDistancePct: number;
    /** How much strike-distance from Coinbase spot shifts probability (0–1). */
    spotDistanceWeight: number;
    /** How much Coinbase spot momentum shifts probability (0–1). */
    spotMomentumWeight: number;
    /** When true, require Coinbase spot direction to agree with Kalshi trend. */
    spotConfirmationRequired: boolean;
    /** When true, skip entries when Coinbase RSI is past exhaustion thresholds. */
    rsiExhaustionGateEnabled: boolean;
    /** Skip entries when RSI is past this extreme on the entry side (0 = off). YES blocked when RSI > this; NO blocked when RSI < 100−this. */
    rsiExhaustionMaxEntry: number;
    /**
     * YES-only RSI cap on 15m crypto tickers (`*15M*` event prefix). When > 0, overrides
     * `rsiExhaustionMaxEntry` for YES on those markets only.
     */
    rsiExhaustionMaxEntry15mYes: number;
    /** Skip entries when volume trend (recent/prior ratio) is below this (0 = off). */
    volumeMinTrendForEntry: number;
    /** When true, require EMA5/EMA9 cross to agree with trade direction. */
    emaCrossConfirmEnabled: boolean;
    /** Allow adding to an existing position if the signal is still strong. */
    topUpEnabled: boolean;
    /** Minimum ms between entries on the same ticker (after initial top-up wait). */
    topUpCooldownMs: number;
    /** Min completed trading cycles since first open before any top-up (see `scanCount` at entry). */
    topUpMinCyclesSinceOpen: number;
    /** Min ms since `openedAt` (first trade) before any top-up; OR with cycles above. */
    topUpMinMsSinceFirstOpen: number;
    /** Maximum number of top-ups per position (1 = initial + 1 add). */
    topUpMaxCount: number;
    /** Multiplier on minEdgePct for top-ups (e.g. 1.5 = 50% higher edge required). */
    topUpEdgeMultiplier: number;
    /** Multiplier on minTrendStrength for top-ups. */
    topUpTrendMultiplier: number;
    /** Top-up only: require market to be within this many minutes of close (0 = off). */
    topUpMaxMinutesToClose: number;
    /**
     * Top-up only: min (spot−strike)/strike as % in the trade direction (0 = off).
     * Same notion as dashboard “% from strike”: YES needs ≥ this; NO needs ≤ −this.
     */
    topUpMinSpotVsStrikePct: number;
    /**
     * If edge ≥ this (%) and market age < highEdgeDeferMaxMarketAgeMinutes and
     * (spread ≥ highEdgeDeferMinSpread OR thin history OR opening-snipe path), skip this cycle. 0 = off.
     */
    highEdgeDeferMinEdgePct: number;
    /** Only defer when minutes since `market.open_time` is below this (exclusive upper bound). */
    highEdgeDeferMaxMarketAgeMinutes: number;
    /** "Spread wide" for deferral: combined YES+NO spread (implied asks − 1) ≥ this. */
    highEdgeDeferMinSpread: number;
    /** Thin history: price snapshot count ≤ minSnapshots + this (0 = only at floor). */
    highEdgeDeferThinHistoryExtraSnapshots: number;
    /** Dashboard/runtime: when false, never defer on high-edge early-open rules. */
    highEdgeDeferEnabled: boolean;
    /**
     * Main path only: score YES and NO independently and pick highest edgePct among
     * legs that pass per-side gates. Opening snipe unchanged. Default off.
     */
    dualLegEdgeSelectionEnabled: boolean;
  };
  coinbase: {
    enabled: boolean;
    apiKey: string;
    apiSecret: string;
  };
  /** Expo push when Coinbase spot moves sharply over a short window (trading engine). */
  spotMovePush: {
    enabled: boolean;
    /** Fallback % when a watched prefix has no entry in `minMovePctByPrefix`. */
    defaultMinMovePct: number;
    /** Absolute % move over `windowMinutes` required to alert, keyed by Kalshi prefix. */
    minMovePctByPrefix: Record<string, number>;
    windowMinutes: number;
    cooldownMinutes: number;
    /** Kalshi asset prefixes (e.g. KXBTC) with Coinbase spot mapping. */
    watchPrefixes: string[];
  };
  scanIntervalMs: number;
  orderbook: {
    minIntervalMs: number;
    maxRetries: number;
    retryBaseMs: number;
  };
  markets: {
    cryptoOnly: boolean;
    cryptoExcludeEventPrefixes: string[];
    cryptoEventPrefixes: string[];
    cryptoUseSeriesMarketFetch: boolean;
    cryptoSeriesTickers: string[];
    cryptoIntradayOnly: boolean;
    crypto15mOnly: boolean;
    /** e.g. KXETH — drop tickers/events starting with these (see analyze-trades buckets). */
    cryptoExcludeTickerPrefixes: string[];
  };
  /**
   * When true, each live trading cycle fetches Kalshi portfolio fills and adds missing
   * buy orders to Firestore as `external` trades (manual app trades).
   */
  syncKalshiAppTrades: boolean;
  /** Lower bound for fills API `min_ts` (Unix seconds = now − this many hours). Default 24. */
  syncKalshiAppTradesLookbackHours: number;
  /**
   * Minimum ms between engine-triggered Kalshi app syncs (0 = only the per-iteration gate applies).
   * Persists `lastKalshiAppSyncAtMs` on `bot/state`.
   */
  syncKalshiAppTradesMinIntervalMs: number;
  aiModel: {
    enabled: boolean;
    sequenceLength: number;
    validationSplit: number;
    epochs: number;
    batchSize: number;
    learningRate: number;
    gruUnits: number;
    denseUnits: number;
    dropoutRate: number;
    autoClassWeight: boolean;
    /** Additional multiplier on the loss class (0) weight after auto/manual balancing. */
    lossClassWeightMultiplier: number;
    /** Optional focal loss gamma (0 disables focal loss and uses BCE). */
    focalLossGamma: number;
    /** Focal loss alpha for positive class weighting. */
    focalLossAlpha: number;
    /**
     * Multiplier on false-positive PnL in epoch checkpoint objective only (not training loss).
     * Persisted run metrics stay unweighted economic cost.
     */
    lossObjectiveFpWeight: number;
    /**
     * Run PR-AUC / PnL-weighted objective (extra full-val predict) every N epochs.
     * 1 = every epoch (default). Larger values skip work between checks; last epoch always runs.
     */
    objectiveCheckpointEveryNEpochs: number;
    /** Enable layer norm after recurrent output. */
    useLayerNorm: boolean;
    /** Optional second hidden layer width for MLP head (0 disables). */
    denseUnits2: number;
    /** Experimental shared trunk with win + downside heads. */
    twoHeadEnabled: boolean;
    /** Oversample minority class in training set before fitting. */
    balancedMinibatches: boolean;
    /** Exclude |pnl| below this value from labeling/training. */
    labelDeadzonePnl: number;
    /**
     * `settlement_pnl`: y = P&L > 0. `block_entry`: y = 0 on losses and on
     * near-strike structural FP patterns (gate-focused hard negatives).
     */
    labelMode: "settlement_pnl" | "block_entry";
    /** Temperature scaling on validation probabilities. */
    calibrationEnabled: boolean;
    minSettledTrades: number;
    /** Run cloud training schedule when enabled. */
    scheduledTrainingEnabled: boolean;
    /** Cron schedule for cloud training function (ET timezone). */
    scheduleCron: string;
    /**
     * When true, skip entries with in-band predicted loss (prob in band and below threshold).
     * Independent of `aiDecisionMultiplier`.
     */
    blockInBandLosses: boolean;
    /**
     * When true, training sequences use only label trades whose stored entry
     * `aiPredWinProb` is in [confidenceLowerBound, confidenceUpperBound].
     */
    trainInBandOnly: boolean;
    /** Threshold used to label predictions as win/loss. */
    confidenceThreshold: number;
    /** Loss label when predicted win prob is <= this bound. */
    confidenceLowerBound: number;
    /** Win label when predicted win prob is >= this bound. */
    confidenceUpperBound: number;
    /**
     * Multiplies contract count when the model predicts an in-band win (1 = off).
     * Capped by max position size, resting depth, risk checks, and min estimated P&L.
     */
    aiDecisionMultiplier: number;
    /**
     * Multiplies contract count when the model predicts an in-band loss (1 = off).
     * Use values below 1 (e.g. 0.5) to size down instead of blocking via `blockInBandLosses`.
     */
    aiLossDecisionMultiplier: number;
    /**
     * When true and `blockInBandLosses` is false, persist `aiShadowWouldBlock` on entries
     * that would have been blocked in-band.
     */
    shadowGateLoggingEnabled: boolean;
    /**
     * Score epoch checkpoints on the validation holdout at `promotionHoldoutThreshold`
     * (TP/FP gate metrics) instead of val AUC alone.
     */
    promotionHoldoutCheckpointEnabled: boolean;
    /** Threshold for promotion-holdout checkpoint selection (default 0.68). */
    promotionHoldoutThreshold: number;
    /** Max false positives when picking promotion-holdout checkpoint. */
    promotionHoldoutMaxFp: number;
    /**
     * Synthetic JSONL path for training merge (`AI_TRAINING_SYNTHETIC_JSONL`).
     * `none` / `off` / `0` disables; any other value is a path (relative to `functions/` cwd).
     */
    trainingSyntheticJsonl: string;
    /**
     * When true, `runTradingCycle` backfills missing `entryRsi` / momentum / strike %
     * on loaded trades via Coinbase (batched writes; no extra Firestore reads).
     */
    spotEntryCycleBackfill: boolean;
    /** Max deduped Coinbase candle fetches per cycle for spot-at-entry backfill. */
    spotEntryCycleBackfillMaxFetches: number;
  };
};

export type AiModelConfig = Config["aiModel"];

let _config: Config | null = null;

/** Clears cached config so the next read rebuilds from `process.env` (Vitest only). */
export function resetConfigCacheForTests(): void {
  _config = null;
}

/**
 * Momentum block from env only (no Kalshi / third-party API keys).
 * Used by offline tools such as `npm run analyze:trades` so they run without trading credentials.
 */
export function buildMomentumConfigFromEnv(): Config["momentum"] {
  return {
    minSnapshots: optionalNum("MOMENTUM_MIN_SNAPSHOTS", 4),
    minTrendStrength: optionalNum("MOMENTUM_MIN_TREND_STRENGTH", 0.6),
    minPriceMove: optionalNum("MOMENTUM_MIN_PRICE_MOVE", 0.001),
    minEdgePct: optionalNum("MOMENTUM_MIN_EDGE_PCT", 3),
    maxEntryImpliedAsk: optionalNum("MOMENTUM_MAX_ENTRY_IMPLIED_ASK", 0.88),
    minEntryImpliedAsk: optionalNum("MOMENTUM_MIN_ENTRY_IMPLIED_ASK", 0.55),
    cheapEntryMaxImpliedAsk: optionalNum(
      "MOMENTUM_CHEAP_ENTRY_MAX_IMPLIED_ASK",
      0.65,
    ),
    cheapEntryMinEdgeMultiplier: optionalNum(
      "MOMENTUM_CHEAP_ENTRY_MIN_EDGE_MULT",
      1.5,
    ),
    cheapEntryMinTrendStrengthMultiplier: optionalNum(
      "MOMENTUM_CHEAP_ENTRY_MIN_TREND_MULT",
      1.2,
    ),
    minCounterpartyDepth: optionalNum("MOMENTUM_MIN_COUNTERPARTY_DEPTH", 8),
    openingSnipeEnabled: optionalBool("MOMENTUM_OPENING_SNIPE_ENABLED", true),
    openingMinDominance: optionalNum("MOMENTUM_OPENING_MIN_DOMINANCE", 0.05),
    useLooseListingFilter: optionalBool("MOMENTUM_LOOSE_LISTING_FILTER", true),
    minListingVolume: optionalNum("MOMENTUM_MIN_LISTING_VOLUME", 0),
    maxSpread: optionalNum("MOMENTUM_MAX_SPREAD", 0.06),
    maxDirectionalSpread: optionalNum("MOMENTUM_MAX_DIRECTIONAL_SPREAD", 0),
    depthWeight: optionalNum("MOMENTUM_DEPTH_WEIGHT", 0.05),
    minDisplacement: optionalNum("MOMENTUM_MIN_DISPLACEMENT", 0.005),
    probBoostPerStrength: optionalNum("MOMENTUM_PROB_BOOST_PER_STRENGTH", 0.15),
    minPositionSize: optionalNum("MOMENTUM_MIN_POSITION_SIZE", 20),
    positionSizingMode: optionalPositionSizingMode(
      "MOMENTUM_POSITION_SIZING_MODE",
      "edge",
    ),
    positionSizingTrendWeight: optionalNum(
      "MOMENTUM_POSITION_SIZING_TREND_WEIGHT",
      0.5,
    ),
    positionSizingSpreadRef: optionalNum(
      "MOMENTUM_POSITION_SIZING_SPREAD_REF",
      0.15,
    ),
    lossCooldownMs: optionalNum("MOMENTUM_LOSS_COOLDOWN_MS", 120_000),
    minStrikeDistancePct: optionalNum("MOMENTUM_MIN_STRIKE_DISTANCE_PCT", 0.2),
    spotDistanceWeight: optionalNum("MOMENTUM_SPOT_DISTANCE_WEIGHT", 0.1),
    spotMomentumWeight: optionalNum("MOMENTUM_SPOT_MOMENTUM_WEIGHT", 0.05),
    spotConfirmationRequired: optionalBool(
      "MOMENTUM_SPOT_CONFIRMATION_REQUIRED",
      false,
    ),
    rsiExhaustionGateEnabled: optionalBool(
      "MOMENTUM_RSI_EXHAUSTION_GATE_ENABLED",
      false,
    ),
    rsiExhaustionMaxEntry: optionalNum("MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY", 78),
    rsiExhaustionMaxEntry15mYes: optionalNum(
      "MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY_15M_YES",
      72,
    ),
    volumeMinTrendForEntry: optionalNum(
      "MOMENTUM_VOLUME_MIN_TREND_FOR_ENTRY",
      0.2,
    ),
    emaCrossConfirmEnabled: optionalBool(
      "MOMENTUM_EMA_CROSS_CONFIRM_ENABLED",
      true,
    ),
    topUpEnabled: optionalBool("MOMENTUM_TOP_UP_ENABLED", true),
    topUpCooldownMs: optionalNum("MOMENTUM_TOP_UP_COOLDOWN_MS", 60_000),
    topUpMinCyclesSinceOpen: optionalNum(
      "MOMENTUM_TOP_UP_MIN_CYCLES_SINCE_OPEN",
      3,
    ),
    topUpMinMsSinceFirstOpen: optionalNum(
      "MOMENTUM_TOP_UP_MIN_MS_SINCE_FIRST_OPEN",
      300_000,
    ),
    topUpMaxCount: optionalNum("MOMENTUM_TOP_UP_MAX_COUNT", 1),
    topUpEdgeMultiplier: optionalNum("MOMENTUM_TOP_UP_EDGE_MULTIPLIER", 1.3),
    topUpTrendMultiplier: optionalNum("MOMENTUM_TOP_UP_TREND_MULTIPLIER", 1.5),
    topUpMaxMinutesToClose: optionalNum(
      "MOMENTUM_TOP_UP_MAX_MINUTES_TO_CLOSE",
      10,
    ),
    topUpMinSpotVsStrikePct: optionalNum(
      "MOMENTUM_TOP_UP_MIN_SPOT_VS_STRIKE_PCT",
      0.15,
    ),
    highEdgeDeferMinEdgePct: optionalNum(
      "MOMENTUM_HIGH_EDGE_DEFER_MIN_EDGE_PCT",
      20,
    ),
    highEdgeDeferMaxMarketAgeMinutes: optionalNum(
      "MOMENTUM_HIGH_EDGE_DEFER_MAX_MARKET_AGE_MINUTES",
      1,
    ),
    highEdgeDeferMinSpread: optionalNum(
      "MOMENTUM_HIGH_EDGE_DEFER_MIN_SPREAD",
      0.04,
    ),
    highEdgeDeferThinHistoryExtraSnapshots: optionalNum(
      "MOMENTUM_HIGH_EDGE_DEFER_THIN_HISTORY_EXTRA",
      0,
    ),
    highEdgeDeferEnabled: optionalBool(
      "MOMENTUM_HIGH_EDGE_DEFER_ENABLED",
      true,
    ),
    dualLegEdgeSelectionEnabled: optionalBool(
      "MOMENTUM_DUAL_LEG_EDGE_ENABLED",
      false,
    ),
  };
}

/** AI model config from env only; does not require Kalshi credentials. */
export function buildAiModelConfigFromEnv(): AiModelConfig {
  const lowerBound = Math.min(
    0.98,
    Math.max(0.01, optionalNum("AI_MODEL_CONFIDENCE_LOWER_BOUND", 0.45)),
  );
  const upperBound = Math.min(
    0.99,
    Math.max(
      lowerBound + 0.01,
      optionalNum("AI_MODEL_CONFIDENCE_UPPER_BOUND", 0.95),
    ),
  );
  const threshold = Math.min(
    upperBound,
    Math.max(lowerBound, optionalNum("AI_MODEL_CONFIDENCE_THRESHOLD", 0.78)),
  );
  return {
    enabled: optionalBool("AI_MODEL_ENABLED", true),
    blockInBandLosses: optionalBool("AI_MODEL_BLOCK_IN_BAND_LOSSES", false),
    trainInBandOnly: optionalBool("AI_MODEL_TRAIN_IN_BAND_ONLY", false),
    sequenceLength: Math.max(2, optionalNum("AI_MODEL_SEQUENCE_LENGTH", 64)),
    validationSplit: Math.min(
      0.5,
      Math.max(0.1, optionalNum("AI_MODEL_VALIDATION_SPLIT", 0.25)),
    ),
    epochs: Math.max(1, optionalNum("AI_MODEL_EPOCHS", 30)),
    batchSize: Math.max(4, optionalNum("AI_MODEL_BATCH_SIZE", 64)),
    learningRate: Math.max(1e-5, optionalNum("AI_MODEL_LEARNING_RATE", 0.0012)),
    gruUnits: Math.max(8, optionalNum("AI_MODEL_GRU_UNITS", 32)),
    denseUnits: Math.max(4, optionalNum("AI_MODEL_DENSE_UNITS", 24)),
    dropoutRate: Math.min(
      0.8,
      Math.max(0, optionalNum("AI_MODEL_DROPOUT_RATE", 0.2)),
    ),
    autoClassWeight: optionalBool("AI_MODEL_AUTO_CLASS_WEIGHT", true),
    lossClassWeightMultiplier: Math.max(
      0.1,
      optionalNum("AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER", 1),
    ),
    focalLossGamma: Math.max(0, optionalNum("AI_MODEL_FOCAL_GAMMA", 1.5)),
    focalLossAlpha: Math.min(
      0.99,
      Math.max(0.01, optionalNum("AI_MODEL_FOCAL_ALPHA", 0.15)),
    ),
    lossObjectiveFpWeight: Math.max(
      0.1,
      optionalNum("AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT", 3),
    ),
    objectiveCheckpointEveryNEpochs: Math.max(
      1,
      Math.floor(
        optionalNum("AI_MODEL_OBJECTIVE_CHECKPOINT_EVERY_N_EPOCHS", 1),
      ),
    ),
    useLayerNorm: optionalBool("AI_MODEL_USE_LAYER_NORM", true),
    denseUnits2: Math.max(0, optionalNum("AI_MODEL_DENSE_UNITS_2", 8)),
    twoHeadEnabled: optionalBool("AI_MODEL_TWO_HEAD_ENABLED", false),
    balancedMinibatches: optionalBool("AI_MODEL_BALANCED_MINIBATCHES", false),
    labelDeadzonePnl: Math.max(
      0,
      optionalNum("AI_MODEL_LABEL_DEADZONE_PNL", 0),
    ),
    labelMode: parseGruLabelMode(
      optionalEnv("AI_MODEL_LABEL_MODE", "settlement_pnl"),
    ),
    calibrationEnabled: optionalBool("AI_MODEL_CALIBRATION_ENABLED", true),
    minSettledTrades: Math.max(
      100,
      optionalNum("AI_MODEL_MIN_SETTLED_TRADES", 400),
    ),
    scheduledTrainingEnabled: optionalBool(
      "AI_MODEL_SCHEDULED_TRAINING_ENABLED",
      true,
    ),
    scheduleCron: optionalEnv("AI_MODEL_SCHEDULE_CRON", "0 */6 * * *"),
    confidenceThreshold: threshold,
    confidenceLowerBound: lowerBound,
    confidenceUpperBound: upperBound,
    aiDecisionMultiplier: clampAiDecisionMultiplier(
      optionalNum("AI_MODEL_DECISION_MULTIPLIER", 1),
    ),
    aiLossDecisionMultiplier: clampAiDecisionMultiplier(
      optionalNum("AI_MODEL_LOSS_DECISION_MULTIPLIER", 1),
    ),
    shadowGateLoggingEnabled: optionalBool(
      "AI_MODEL_SHADOW_GATE_LOGGING",
      true,
    ),
    promotionHoldoutCheckpointEnabled: optionalBool(
      "AI_MODEL_PROMOTION_HOLDOUT_CHECKPOINT",
      true,
    ),
    promotionHoldoutThreshold: Math.min(
      0.99,
      Math.max(0.01, optionalNum("AI_MODEL_PROMOTION_HOLDOUT_THRESHOLD", 0.68)),
    ),
    promotionHoldoutMaxFp: Math.max(
      1,
      Math.floor(optionalNum("AI_MODEL_PROMOTION_HOLDOUT_MAX_FP", 35)),
    ),
    trainingSyntheticJsonl: optionalEnv(
      "AI_TRAINING_SYNTHETIC_JSONL",
      // "ml-datasets/synthetic-settled.jsonl",
      "none",
    ),
    spotEntryCycleBackfill: optionalBool("AI_SPOT_ENTRY_CYCLE_BACKFILL", true),
    spotEntryCycleBackfillMaxFetches: Math.max(
      1,
      optionalNum("AI_SPOT_ENTRY_CYCLE_BACKFILL_MAX_FETCHES", 48),
    ),
  };
}

/** Momentum + max position size from env only — for `analyze:trades` without API keys. */
export function tradeAnalysisSizingFromEnv(): {
  momentum: Config["momentum"];
  maxPositionSize: number;
} {
  return {
    momentum: buildMomentumConfigFromEnv(),
    maxPositionSize: optionalNum("MAX_POSITION_SIZE", 50),
  };
}

function buildConfig(): Config {
  return {
    kalshi: {
      apiKey: requireEnv("KALSHI_API_KEY"),
      privateKeyPem: process.env["KALSHI_PRIVATE_KEY_PEM"],
      baseUrl: optionalEnv(
        "KALSHI_BASE_URL",
        "https://api.elections.kalshi.com/trade-api/v2",
      ),
    },

    risk: {
      maxPositionSize: optionalNum("MAX_POSITION_SIZE", 50),
      maxOpenPositions: optionalNum("MAX_OPEN_POSITIONS", 7),
      dailyLossLimit: optionalNum("DAILY_LOSS_LIMIT", 500),
      totalCapitalLimit: optionalNum("TOTAL_CAPITAL_LIMIT", 250),
      lossStreakPauseEnabled: optionalBool("LOSS_STREAK_PAUSE_ENABLED", false),
      lossStreakMinLosses: Math.max(
        1,
        optionalNum("LOSS_STREAK_MIN_LOSSES", 3),
      ),
      lossStreakWindowMinutes: Math.max(
        1,
        optionalNum("LOSS_STREAK_WINDOW_MINUTES", 60),
      ),
      lossStreakMaxLossAmount: Math.max(
        0.01,
        optionalNum("LOSS_STREAK_MAX_LOSS_AMOUNT", 50),
      ),
      lossStreakAutoResumeAfterHours: Math.min(
        12,
        Math.max(0, optionalNum("LOSS_STREAK_AUTO_RESUME_AFTER_HOURS", 0)),
      ),
    },

    signal: {
      minVolume: optionalNum("MIN_VOLUME", 25_000),
      minVolume15m: envDefined("MIN_VOLUME_15M")
        ? optionalNum("MIN_VOLUME_15M", 0)
        : undefined,
      shortTermMaxCloseHours: optionalNum(
        "SHORT_TERM_MAX_CLOSE_HOURS",
        FIFTEEN_MINUTE_SCANNER_DEFAULTS.shortTermMaxCloseHours,
      ),
      shortTermMinCloseMinutes: optionalNum(
        "SHORT_TERM_MIN_CLOSE_MINUTES",
        FIFTEEN_MINUTE_SCANNER_DEFAULTS.shortTermMinCloseMinutes,
      ),
      minMinutesAfterOpen: optionalNum("MIN_MINUTES_AFTER_OPEN", 0),
      coinFlipMaxMidDeviation: optionalNum("COIN_FLIP_MAX_MID_DEVIATION", 0),
      minMinutesBeforeClose: optionalNum("MIN_MINUTES_BEFORE_CLOSE", 0),
      maxMinutesToClose: optionalNum("MAX_MINUTES_TO_CLOSE", 16),
      disabledEntryHoursEt: normalizeHoursEt(
        optionalCommaList("DISABLED_ENTRY_HOURS_ET", []).map((h) => Number(h)),
      ),
      entryHoursStrictModeEnabled: optionalBool(
        "ENTRY_HOURS_STRICT_MODE_ENABLED",
        false,
      ),
      entryHoursStrictMinStrikeDistancePct: optionalNum(
        "ENTRY_HOURS_STRICT_MIN_STRIKE_DISTANCE_PCT",
        0.5,
      ),
    },

    paperTrade: optionalBool("PAPER_TRADE", false),
    paperInitialBalance: optionalNum("PAPER_INITIAL_BALANCE", 100_000),

    exit: {
      minProfitPct: optionalNum("EXIT_MIN_PROFIT_PCT", 0),
      takeProfitDecliningSnapshots: optionalNum(
        "EXIT_TP_DECLINING_SNAPSHOTS",
        4,
      ),
      trailingGivebackProfitPctPoints: optionalNum(
        "EXIT_TRAIL_GIVEBACK_PCT_POINTS",
        0,
      ),
      trailingMinPeakProfitPct: optionalNum(
        "EXIT_TRAIL_MIN_PEAK_PROFIT_PCT",
        2,
      ),
      closeDeadlineMinutes: optionalNum("EXIT_CLOSE_DEADLINE_MINUTES", 3),
      enabled: optionalBool("EXIT_MONITOR_ENABLED", true),
      stopLossPct: optionalNum("EXIT_STOP_LOSS_PCT", 18),
      stopLossSpotProximityPct: optionalNum(
        "EXIT_STOP_LOSS_SPOT_PROXIMITY_PCT",
        0.5,
      ),
      reversalExitEnabled: optionalBool("EXIT_REVERSAL_EXIT_ENABLED", true),
      reversalMinSnapshots: optionalNum("EXIT_REVERSAL_MIN_SNAPSHOTS", 8),
      reversalTrendStrength: optionalNum("EXIT_REVERSAL_TREND_STRENGTH", 0.72),
      reversalMinHoldMs: optionalNum("EXIT_REVERSAL_MIN_HOLD_MS", 120_000),
      reversalMinDisplacement: optionalNum(
        "EXIT_REVERSAL_MIN_DISPLACEMENT",
        0.012,
      ),
      reversalMinPriceMove: optionalNum("EXIT_REVERSAL_MIN_PRICE_MOVE", 0.002),
      hedgeEnabled: optionalBool("EXIT_HEDGE_ENABLED", true),
      hedgeMaxMinutesToClose: optionalNum("EXIT_HEDGE_MAX_MINUTES_TO_CLOSE", 5),
      hedgeSizeMultiplier: optionalNum("EXIT_HEDGE_SIZE_MULTIPLIER", 1.5),
      earlyTakeProfitEnabled: optionalBool("EXIT_EARLY_TP_ENABLED", true),
      earlyTakeProfitPrice: optionalNum("EXIT_EARLY_TP_PRICE", 0.95),
      earlyTakeProfitMinMinutesLeft: optionalNum(
        "EXIT_EARLY_TP_MIN_MINUTES_LEFT",
        8,
      ),
      earlyTakeProfitMaxSpotDistancePct: optionalNum(
        "EXIT_EARLY_TP_MAX_SPOT_DISTANCE_PCT",
        0.03,
      ),
      earlyCutLossEnabled: optionalBool("EXIT_EARLY_CL_ENABLED", false),
      earlyCutLossPrice: optionalNum("EXIT_EARLY_CL_PRICE", 0.09),
      earlyCutLossMinMinutesLeft: optionalNum(
        "EXIT_EARLY_CL_MIN_MINUTES_LEFT",
        9,
      ),
    },

    momentum: buildMomentumConfigFromEnv(),

    coinbase: {
      enabled: optionalBool(
        "COINBASE_ENABLED",
        envDefined("COINBASE_API_KEY") && envDefined("COINBASE_API_SECRET"),
      ),
      apiKey: optionalEnv("COINBASE_API_KEY", ""),
      apiSecret: optionalEnv("COINBASE_API_SECRET", ""),
    },

    spotMovePush: (() => {
      const defaultMinMovePct = optionalNum("SPOT_MOVE_PUSH_MIN_PCT", 0.3);
      const watchPrefixes = optionalCommaList("SPOT_MOVE_PUSH_WATCH_PREFIXES", [
        "KXBTC",
        "KXETH",
        "KXSOL",
        "KXXRP",
        "KXDOGE",
      ]);
      return {
        enabled: optionalBool("SPOT_MOVE_PUSH_ENABLED", true),
        defaultMinMovePct,
        minMovePctByPrefix: Object.fromEntries(
          watchPrefixes.map((prefix) => [prefix, defaultMinMovePct]),
        ),
        windowMinutes: optionalNum("SPOT_MOVE_PUSH_WINDOW_MINUTES", 5),
        cooldownMinutes: optionalNum("SPOT_MOVE_PUSH_COOLDOWN_MINUTES", 10),
        watchPrefixes,
      };
    })(),

    scanIntervalMs: optionalNum("SCAN_INTERVAL_MS", 10_000),

    orderbook: {
      minIntervalMs: optionalNum("ORDERBOOK_MIN_INTERVAL_MS", 120),
      maxRetries: optionalNum("ORDERBOOK_MAX_RETRIES", 12),
      retryBaseMs: optionalNum("ORDERBOOK_RETRY_BASE_MS", 500),
    },

    markets: {
      cryptoOnly: optionalBool("CRYPTO_ONLY", true),
      cryptoExcludeEventPrefixes: optionalCommaList(
        "CRYPTO_EXCLUDE_EVENT_PREFIXES",
        ["KXSOLAR"],
      ),
      cryptoEventPrefixes: optionalCommaList("CRYPTO_EVENT_PREFIXES", [
        "KXBTC",
        "KXSOL",
        "KXXRP",
        "KXBNB",
        "KXETH",
        "KXDOGE",
      ]),
      cryptoUseSeriesMarketFetch: optionalBool(
        "CRYPTO_USE_SERIES_MARKET_FETCH",
        true,
      ),
      cryptoSeriesTickers: optionalCommaList("CRYPTO_SERIES_TICKERS", []),
      cryptoIntradayOnly: optionalBool("CRYPTO_INTRADAY_ONLY", true),
      crypto15mOnly: optionalBool("CRYPTO_15M_ONLY", true),
      cryptoExcludeTickerPrefixes: optionalCommaList(
        "CRYPTO_EXCLUDE_TICKER_PREFIXES",
        // ["KXHYPE", "KXDOGE"],
        [],
      ),
    },

    syncKalshiAppTrades: optionalBool("SYNC_KALSHI_APP_TRADES", false),
    syncKalshiAppTradesLookbackHours: Math.max(
      1,
      optionalNum("SYNC_KALSHI_APP_TRADES_LOOKBACK_HOURS", 24),
    ),
    syncKalshiAppTradesMinIntervalMs: Math.max(
      0,
      optionalNum("SYNC_KALSHI_APP_TRADES_MIN_INTERVAL_MS", 0),
    ),
    aiModel: buildAiModelConfigFromEnv(),
  };
}

export const config: Config = new Proxy({} as Config, {
  get(_target, prop, receiver) {
    if (!_config) _config = buildConfig();
    return Reflect.get(_config, prop, receiver);
  },
});

/** Implied ask / bid price in (0,1) for override fields. */
export function clampImpliedAskOverride(n: number): number {
  if (!Number.isFinite(n)) return 0.55;
  return Math.min(0.99, Math.max(0.01, n));
}

/** Cheap-entry upper bound: 0 = disabled; else interior (0,1). */
export function clampCheapEntryMaxAsk(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(0.99, Math.max(0.01, n));
}

/** Clamp dashboard/env AI entry size multiplier (applied on in-band predicted wins). */
export function clampAiDecisionMultiplier(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(3, Math.max(0.25, n));
}

function clampAiBound(n: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.min(0.99, Math.max(0.01, n));
}

function normalizeAiConfidenceBounds(
  lower: number,
  upper: number,
): { lower: number; upper: number } {
  const low = clampAiBound(lower, 0.45);
  const high = clampAiBound(upper, 0.6);
  if (high <= low) {
    return { lower: Math.max(0.01, high - 0.01), upper: high };
  }
  return { lower: low, upper: high };
}

function normalizeAiThreshold(
  threshold: number,
  lower: number,
  upper: number,
): number {
  const t = clampAiBound(threshold, 0.6);
  return Math.min(upper, Math.max(lower, t));
}

export function applyRiskOverrides(overrides: {
  maxPositionSize?: number;
  maxOpenPositions?: number;
  dailyLossLimit?: number;
  totalCapitalLimit?: number;
  lossStreakPauseEnabled?: boolean;
  lossStreakMinLosses?: number;
  lossStreakWindowMinutes?: number;
  lossStreakMaxLossAmount?: number;
  lossStreakAutoResumeAfterHours?: number;
  shortTermMaxCloseHours?: number;
  shortTermMinCloseMinutes?: number;
  minMinutesAfterOpen?: number;
  minMinutesBeforeClose?: number;
  maxMinutesToClose?: number;
  disabledEntryHoursEt?: number[];
  entryHoursStrictModeEnabled?: boolean;
  entryHoursStrictMinStrikeDistancePct?: number;
  minStrikeDistancePct?: number;
  maxSpread?: number;
  maxDirectionalSpread?: number;
  minDisplacement?: number;
  minTrendStrength?: number;
  volumeMinTrendForEntry?: number;
  topUpEnabled?: boolean;
  topUpMinSpotVsStrikePct?: number;
  topUpCooldownSec?: number;
  topUpMinCyclesSinceOpen?: number;
  topUpMinMinutesSinceFirstOpen?: number;
  topUpMaxCount?: number;
  topUpEdgeMultiplier?: number;
  topUpTrendMultiplier?: number;
  topUpMaxMinutesToClose?: number;
  earlyTakeProfitEnabled?: boolean;
  earlyTakeProfitPrice?: number;
  earlyTakeProfitMinMinutesLeft?: number;
  earlyTakeProfitMaxSpotDistancePct?: number;
  earlyCutLossEnabled?: boolean;
  earlyCutLossPrice?: number;
  earlyCutLossMinMinutesLeft?: number;
  exitMonitorEnabled?: boolean;
  stopLossPct?: number;
  stopLossSpotProximityPct?: number;
  /** When set, replaces active crypto event/series prefixes for scanning. */
  cryptoEventPrefixes?: string[];
  highEdgeDeferEnabled?: boolean;
  dualLegEdgeSelectionEnabled?: boolean;
  highEdgeDeferMinEdgePct?: number;
  highEdgeDeferMaxMarketAgeMinutes?: number;
  highEdgeDeferMinSpread?: number;
  highEdgeDeferThinHistoryExtraSnapshots?: number;
  rsiExhaustionGateEnabled?: boolean;
  rsiExhaustionMaxEntry15mYes?: number;
  positionSizingMode?: "edge" | "trend_spread";
  positionSizingTrendWeight?: number;
  positionSizingSpreadRef?: number;
  minEntryImpliedAsk?: number;
  maxEntryImpliedAsk?: number;
  cheapEntryMaxImpliedAsk?: number;
  cheapEntryMinEdgeMultiplier?: number;
  cheapEntryMinTrendStrengthMultiplier?: number;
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
}): void {
  if (!_config) _config = buildConfig();
  if (overrides.maxPositionSize !== undefined)
    _config.risk.maxPositionSize = overrides.maxPositionSize;
  if (overrides.maxOpenPositions !== undefined)
    _config.risk.maxOpenPositions = overrides.maxOpenPositions;
  if (overrides.dailyLossLimit !== undefined)
    _config.risk.dailyLossLimit = overrides.dailyLossLimit;
  if (overrides.totalCapitalLimit !== undefined)
    _config.risk.totalCapitalLimit = overrides.totalCapitalLimit;
  if (overrides.lossStreakPauseEnabled !== undefined)
    _config.risk.lossStreakPauseEnabled = overrides.lossStreakPauseEnabled;
  if (overrides.lossStreakMinLosses !== undefined)
    _config.risk.lossStreakMinLosses = Math.max(
      1,
      overrides.lossStreakMinLosses,
    );
  if (overrides.lossStreakWindowMinutes !== undefined)
    _config.risk.lossStreakWindowMinutes = Math.max(
      1,
      overrides.lossStreakWindowMinutes,
    );
  if (overrides.lossStreakMaxLossAmount !== undefined)
    _config.risk.lossStreakMaxLossAmount = Math.max(
      0.01,
      overrides.lossStreakMaxLossAmount,
    );
  if (overrides.lossStreakAutoResumeAfterHours !== undefined)
    _config.risk.lossStreakAutoResumeAfterHours = Math.min(
      12,
      Math.max(0, overrides.lossStreakAutoResumeAfterHours),
    );
  if (overrides.shortTermMaxCloseHours !== undefined)
    _config.signal.shortTermMaxCloseHours = overrides.shortTermMaxCloseHours;
  if (overrides.shortTermMinCloseMinutes !== undefined)
    _config.signal.shortTermMinCloseMinutes =
      overrides.shortTermMinCloseMinutes;
  if (overrides.minMinutesAfterOpen !== undefined)
    _config.signal.minMinutesAfterOpen = overrides.minMinutesAfterOpen;
  if (overrides.minMinutesBeforeClose !== undefined)
    _config.signal.minMinutesBeforeClose = overrides.minMinutesBeforeClose;
  if (overrides.maxMinutesToClose !== undefined)
    _config.signal.maxMinutesToClose = overrides.maxMinutesToClose;
  if (overrides.disabledEntryHoursEt !== undefined)
    _config.signal.disabledEntryHoursEt = normalizeHoursEt(
      overrides.disabledEntryHoursEt,
    );
  if (overrides.entryHoursStrictModeEnabled !== undefined)
    _config.signal.entryHoursStrictModeEnabled =
      overrides.entryHoursStrictModeEnabled;
  if (overrides.entryHoursStrictMinStrikeDistancePct !== undefined)
    _config.signal.entryHoursStrictMinStrikeDistancePct =
      overrides.entryHoursStrictMinStrikeDistancePct;
  if (overrides.minStrikeDistancePct !== undefined)
    _config.momentum.minStrikeDistancePct = overrides.minStrikeDistancePct;
  if (overrides.maxSpread !== undefined)
    _config.momentum.maxSpread = overrides.maxSpread;
  if (overrides.maxDirectionalSpread !== undefined)
    _config.momentum.maxDirectionalSpread = overrides.maxDirectionalSpread;
  if (overrides.minDisplacement !== undefined)
    _config.momentum.minDisplacement = overrides.minDisplacement;
  if (overrides.minTrendStrength !== undefined)
    _config.momentum.minTrendStrength = overrides.minTrendStrength;
  if (overrides.volumeMinTrendForEntry !== undefined) {
    const v = overrides.volumeMinTrendForEntry;
    _config.momentum.volumeMinTrendForEntry = Number.isFinite(v)
      ? Math.max(0, Math.min(10, v))
      : _config.momentum.volumeMinTrendForEntry;
  }
  if (overrides.topUpEnabled !== undefined)
    _config.momentum.topUpEnabled = overrides.topUpEnabled;
  if (overrides.topUpMinSpotVsStrikePct !== undefined)
    _config.momentum.topUpMinSpotVsStrikePct =
      overrides.topUpMinSpotVsStrikePct;
  if (overrides.topUpCooldownSec !== undefined)
    _config.momentum.topUpCooldownMs = Math.round(
      overrides.topUpCooldownSec * 1000,
    );
  if (overrides.topUpMinCyclesSinceOpen !== undefined)
    _config.momentum.topUpMinCyclesSinceOpen =
      overrides.topUpMinCyclesSinceOpen;
  if (overrides.topUpMinMinutesSinceFirstOpen !== undefined)
    _config.momentum.topUpMinMsSinceFirstOpen = Math.round(
      overrides.topUpMinMinutesSinceFirstOpen * 60_000,
    );
  if (overrides.topUpMaxCount !== undefined)
    _config.momentum.topUpMaxCount = overrides.topUpMaxCount;
  if (overrides.topUpEdgeMultiplier !== undefined)
    _config.momentum.topUpEdgeMultiplier = overrides.topUpEdgeMultiplier;
  if (overrides.topUpTrendMultiplier !== undefined)
    _config.momentum.topUpTrendMultiplier = overrides.topUpTrendMultiplier;
  if (overrides.topUpMaxMinutesToClose !== undefined)
    _config.momentum.topUpMaxMinutesToClose = overrides.topUpMaxMinutesToClose;
  if (overrides.earlyTakeProfitEnabled !== undefined)
    _config.exit.earlyTakeProfitEnabled = overrides.earlyTakeProfitEnabled;
  if (overrides.earlyTakeProfitPrice !== undefined)
    _config.exit.earlyTakeProfitPrice = overrides.earlyTakeProfitPrice;
  if (overrides.earlyTakeProfitMinMinutesLeft !== undefined)
    _config.exit.earlyTakeProfitMinMinutesLeft =
      overrides.earlyTakeProfitMinMinutesLeft;
  if (overrides.earlyTakeProfitMaxSpotDistancePct !== undefined)
    _config.exit.earlyTakeProfitMaxSpotDistancePct =
      overrides.earlyTakeProfitMaxSpotDistancePct;
  if (overrides.earlyCutLossEnabled !== undefined)
    _config.exit.earlyCutLossEnabled = overrides.earlyCutLossEnabled;
  if (overrides.earlyCutLossPrice !== undefined)
    _config.exit.earlyCutLossPrice = overrides.earlyCutLossPrice;
  if (overrides.earlyCutLossMinMinutesLeft !== undefined)
    _config.exit.earlyCutLossMinMinutesLeft =
      overrides.earlyCutLossMinMinutesLeft;
  if (overrides.exitMonitorEnabled !== undefined)
    _config.exit.enabled = overrides.exitMonitorEnabled;
  if (overrides.stopLossPct !== undefined)
    _config.exit.stopLossPct = overrides.stopLossPct;
  if (overrides.stopLossSpotProximityPct !== undefined)
    _config.exit.stopLossSpotProximityPct = overrides.stopLossSpotProximityPct;
  if (overrides.cryptoEventPrefixes !== undefined)
    _config.markets.cryptoEventPrefixes = [...overrides.cryptoEventPrefixes];
  if (overrides.highEdgeDeferEnabled !== undefined)
    _config.momentum.highEdgeDeferEnabled = overrides.highEdgeDeferEnabled;
  if (overrides.dualLegEdgeSelectionEnabled !== undefined)
    _config.momentum.dualLegEdgeSelectionEnabled =
      overrides.dualLegEdgeSelectionEnabled;
  if (overrides.highEdgeDeferMinEdgePct !== undefined)
    _config.momentum.highEdgeDeferMinEdgePct =
      overrides.highEdgeDeferMinEdgePct;
  if (overrides.highEdgeDeferMaxMarketAgeMinutes !== undefined)
    _config.momentum.highEdgeDeferMaxMarketAgeMinutes =
      overrides.highEdgeDeferMaxMarketAgeMinutes;
  if (overrides.highEdgeDeferMinSpread !== undefined)
    _config.momentum.highEdgeDeferMinSpread = overrides.highEdgeDeferMinSpread;
  if (overrides.highEdgeDeferThinHistoryExtraSnapshots !== undefined)
    _config.momentum.highEdgeDeferThinHistoryExtraSnapshots =
      overrides.highEdgeDeferThinHistoryExtraSnapshots;
  if (overrides.rsiExhaustionGateEnabled !== undefined)
    _config.momentum.rsiExhaustionGateEnabled =
      overrides.rsiExhaustionGateEnabled;
  if (overrides.rsiExhaustionMaxEntry15mYes !== undefined)
    _config.momentum.rsiExhaustionMaxEntry15mYes = Math.max(
      0,
      Math.min(100, overrides.rsiExhaustionMaxEntry15mYes),
    );
  if (overrides.positionSizingMode !== undefined)
    _config.momentum.positionSizingMode = overrides.positionSizingMode;
  if (overrides.positionSizingTrendWeight !== undefined)
    _config.momentum.positionSizingTrendWeight =
      overrides.positionSizingTrendWeight;
  if (overrides.positionSizingSpreadRef !== undefined)
    _config.momentum.positionSizingSpreadRef =
      overrides.positionSizingSpreadRef;
  if (overrides.minEntryImpliedAsk !== undefined)
    _config.momentum.minEntryImpliedAsk = clampImpliedAskOverride(
      overrides.minEntryImpliedAsk,
    );
  if (overrides.maxEntryImpliedAsk !== undefined)
    _config.momentum.maxEntryImpliedAsk = clampImpliedAskOverride(
      overrides.maxEntryImpliedAsk,
    );
  if (
    overrides.minEntryImpliedAsk !== undefined ||
    overrides.maxEntryImpliedAsk !== undefined
  ) {
    if (
      _config.momentum.minEntryImpliedAsk > _config.momentum.maxEntryImpliedAsk
    ) {
      _config.momentum.maxEntryImpliedAsk = _config.momentum.minEntryImpliedAsk;
    }
  }
  if (overrides.cheapEntryMaxImpliedAsk !== undefined)
    _config.momentum.cheapEntryMaxImpliedAsk = clampCheapEntryMaxAsk(
      overrides.cheapEntryMaxImpliedAsk,
    );
  if (overrides.cheapEntryMinEdgeMultiplier !== undefined) {
    const m = overrides.cheapEntryMinEdgeMultiplier;
    _config.momentum.cheapEntryMinEdgeMultiplier = Number.isFinite(m)
      ? Math.max(1e-6, m)
      : _config.momentum.cheapEntryMinEdgeMultiplier;
  }
  if (overrides.cheapEntryMinTrendStrengthMultiplier !== undefined) {
    const m = overrides.cheapEntryMinTrendStrengthMultiplier;
    _config.momentum.cheapEntryMinTrendStrengthMultiplier = Number.isFinite(m)
      ? Math.max(1, m)
      : _config.momentum.cheapEntryMinTrendStrengthMultiplier;
  }
  if (overrides.aiModelBlockInBandLosses !== undefined) {
    _config.aiModel.blockInBandLosses = overrides.aiModelBlockInBandLosses;
  } else if (overrides.aiModelEnabled !== undefined) {
    _config.aiModel.blockInBandLosses = overrides.aiModelEnabled;
  }
  if (overrides.aiModelEnabled !== undefined) {
    _config.aiModel.enabled = overrides.aiModelEnabled;
  }
  if (
    overrides.aiModelConfidenceLowerBound !== undefined ||
    overrides.aiModelConfidenceUpperBound !== undefined
  ) {
    const normalized = normalizeAiConfidenceBounds(
      overrides.aiModelConfidenceLowerBound ??
        _config.aiModel.confidenceLowerBound,
      overrides.aiModelConfidenceUpperBound ??
        _config.aiModel.confidenceUpperBound,
    );
    _config.aiModel.confidenceLowerBound = normalized.lower;
    _config.aiModel.confidenceUpperBound = normalized.upper;
    _config.aiModel.confidenceThreshold = normalizeAiThreshold(
      _config.aiModel.confidenceThreshold,
      _config.aiModel.confidenceLowerBound,
      _config.aiModel.confidenceUpperBound,
    );
  }
  if (overrides.aiModelConfidenceThreshold !== undefined) {
    _config.aiModel.confidenceThreshold = normalizeAiThreshold(
      overrides.aiModelConfidenceThreshold,
      _config.aiModel.confidenceLowerBound,
      _config.aiModel.confidenceUpperBound,
    );
  }
  if (overrides.aiDecisionMultiplier !== undefined) {
    _config.aiModel.aiDecisionMultiplier = clampAiDecisionMultiplier(
      overrides.aiDecisionMultiplier,
    );
  }
  if (overrides.aiLossDecisionMultiplier !== undefined) {
    _config.aiModel.aiLossDecisionMultiplier = clampAiDecisionMultiplier(
      overrides.aiLossDecisionMultiplier,
    );
  }
  if (overrides.spotMovePushEnabled !== undefined)
    _config.spotMovePush.enabled = overrides.spotMovePushEnabled;
  if (overrides.spotMovePushMinMovePct !== undefined) {
    const pct = overrides.spotMovePushMinMovePct;
    if (Number.isFinite(pct)) {
      const clamped = Math.max(0.05, Math.min(10, pct));
      _config.spotMovePush.defaultMinMovePct = clamped;
      for (const prefix of _config.spotMovePush.watchPrefixes) {
        _config.spotMovePush.minMovePctByPrefix[prefix] = clamped;
      }
    }
  }
  if (overrides.spotMovePushMinMovePctByPrefix !== undefined) {
    const merged = { ..._config.spotMovePush.minMovePctByPrefix };
    for (const [prefix, pct] of Object.entries(
      overrides.spotMovePushMinMovePctByPrefix,
    )) {
      if (Number.isFinite(pct)) {
        merged[prefix] = Math.max(0.05, Math.min(10, pct));
      }
    }
    _config.spotMovePush.minMovePctByPrefix = merged;
  }
  if (overrides.spotMovePushWatchPrefixes !== undefined)
    _config.spotMovePush.watchPrefixes = [
      ...overrides.spotMovePushWatchPrefixes,
    ];
}

export function applyPaperTradeOverride(override: boolean | undefined): void {
  if (!_config) _config = buildConfig();
  if (override !== undefined) {
    _config.paperTrade = override;
  }
}

/**
 * Base `config.momentum` entry-guard fields always match env defaults; per-market overrides
 * supply `minStrikeDistancePct` / spread / trend gates via `configOverridesByMarket` only.
 */
export function resetMomentumEntryGuardsToEnvDefaults(): void {
  if (!_config) _config = buildConfig();
  const envMom = buildConfig().momentum;
  _config.momentum.minStrikeDistancePct = envMom.minStrikeDistancePct;
  _config.momentum.maxSpread = envMom.maxSpread;
  _config.momentum.maxDirectionalSpread = envMom.maxDirectionalSpread;
  _config.momentum.minDisplacement = envMom.minDisplacement;
  _config.momentum.minTrendStrength = envMom.minTrendStrength;
  _config.momentum.volumeMinTrendForEntry = envMom.volumeMinTrendForEntry;
}

/** Base `config.momentum` position-sizing fields match env; per-market overrides only. */
export function resetMomentumPositionSizingToEnvDefaults(): void {
  if (!_config) _config = buildConfig();
  const envMom = buildConfig().momentum;
  _config.momentum.positionSizingMode = envMom.positionSizingMode;
  _config.momentum.positionSizingTrendWeight = envMom.positionSizingTrendWeight;
  _config.momentum.positionSizingSpreadRef = envMom.positionSizingSpreadRef;
}

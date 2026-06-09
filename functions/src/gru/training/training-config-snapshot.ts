import { buildAiModelConfigFromEnv } from "../../config";
import { AiModelConfig } from "../../config/types";
import {
  AI_FEATURE_NAMES,
  DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS,
  DEFAULT_AI_MODEL_DISABLE_FEATURES,
  type AiFeatureName,
  ensureDefaultDisableFeatureGroupsEnv,
  getDisabledFeatureGroups,
  getDisabledFeatures,
  isFeatureEnabledUnderToggles,
} from "./features";

export const GRU_TRAINING_CONFIG_SNAPSHOT_SCHEMA_VERSION = 1;

/** Legacy env keys from pre-threshold rename; maps legacy → canonical. */
const LEGACY_AI_MODEL_ENV_ALIASES: Record<string, string> = {
  AI_MODEL_BLOCK_IN_BAND_LOSSES: "AI_MODEL_BLOCK_PREDICTED_LOSSES",
  AI_MODEL_TRAIN_IN_BAND_ONLY: "AI_MODEL_TRAIN_PRED_WIN_ONLY",
};

/**
 * When copying `envRestore` from an older training archive into `.env`, run through
 * this so legacy keys still apply under the canonical names.
 */
export function normalizeLegacyAiModelEnvRestore(
  envRestore: Record<string, string>,
): Record<string, string> {
  const out = { ...envRestore };
  for (const [legacy, canonical] of Object.entries(
    LEGACY_AI_MODEL_ENV_ALIASES,
  )) {
    if (out[canonical] === undefined && out[legacy] !== undefined) {
      out[canonical] = out[legacy];
    }
  }
  return out;
}

export interface GruTrainingDataSourcesSnapshot {
  trainingSyntheticJsonl: string;
  trainingSyntheticMaxRows: number | null;
  syntheticPathUsed: string | null;
  syntheticCapped: boolean;
  realSettledCount: number;
  syntheticCount: number;
  mergedSettledCount: number;
  externalTradesExcluded: number;
}

/** Per-iteration context (seed, backend) when a CLI run has multiple trainings. */
export interface GruTrainingRunContextSnapshot {
  runIndex: number;
  modelVersion: string;
  trainingSeed?: number;
  tensorflowBackend: string;
  trainingData: GruTrainingDataSourcesSnapshot;
}

/**
 * Resolved knobs + env strings needed to reproduce a training run.
 * Pair with `promotedRun.modelStoragePrefix` when artifacts were persisted.
 */
export interface GruTrainingConfigSnapshot {
  schemaVersion: typeof GRU_TRAINING_CONFIG_SNAPSHOT_SCHEMA_VERSION;
  capturedAt: string;
  aiModel: AiModelConfig;
  featureToggles: {
    disableFeatureGroups: string;
    disableFeatures: string;
    disabledFeatureNames: AiFeatureName[];
    enabledFeatureNames: AiFeatureName[];
  };
  /** Copy-paste env overrides (`AI_MODEL_*`, feature toggles, synthetic path). */
  envRestore: Record<string, string>;
  restoreNotes: string[];
}

function optionalEnvInt(key: string): number | null {
  const raw = process.env[key]?.trim();
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : null;
}

export function listEnabledAiFeatureNames(): AiFeatureName[] {
  ensureDefaultDisableFeatureGroupsEnv();
  const disabledGroups = getDisabledFeatureGroups();
  const disabledFeatures = getDisabledFeatures();
  return AI_FEATURE_NAMES.filter((name) =>
    isFeatureEnabledUnderToggles(name, disabledGroups, disabledFeatures),
  );
}

export function listDisabledAiFeatureNames(): AiFeatureName[] {
  ensureDefaultDisableFeatureGroupsEnv();
  const disabledGroups = getDisabledFeatureGroups();
  const disabledFeatures = getDisabledFeatures();
  return AI_FEATURE_NAMES.filter(
    (name) =>
      !isFeatureEnabledUnderToggles(name, disabledGroups, disabledFeatures),
  );
}

export function buildGruTrainingEnvRestore(
  aiModel: AiModelConfig,
  featureToggles: GruTrainingConfigSnapshot["featureToggles"],
): Record<string, string> {
  const env: Record<string, string> = {
    AI_MODEL_ENABLED: String(aiModel.enabled),
    AI_MODEL_SEQUENCE_LENGTH: String(aiModel.sequenceLength),
    AI_MODEL_VALIDATION_SPLIT: String(aiModel.validationSplit),
    AI_MODEL_EPOCHS: String(aiModel.epochs),
    AI_MODEL_BATCH_SIZE: String(aiModel.batchSize),
    AI_MODEL_LEARNING_RATE: String(aiModel.learningRate),
    AI_MODEL_GRU_UNITS: String(aiModel.gruUnits),
    AI_MODEL_DENSE_UNITS: String(aiModel.denseUnits),
    AI_MODEL_DROPOUT_RATE: String(aiModel.dropoutRate),
    AI_MODEL_AUTO_CLASS_WEIGHT: String(aiModel.autoClassWeight),
    AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER: String(
      aiModel.lossClassWeightMultiplier,
    ),
    AI_MODEL_FOCAL_GAMMA: String(aiModel.focalLossGamma),
    AI_MODEL_FOCAL_ALPHA: String(aiModel.focalLossAlpha),
    AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT: String(aiModel.lossObjectiveFpWeight),
    AI_MODEL_OBJECTIVE_CHECKPOINT_EVERY_N_EPOCHS: String(
      aiModel.objectiveCheckpointEveryNEpochs,
    ),
    AI_MODEL_USE_LAYER_NORM: String(aiModel.useLayerNorm),
    AI_MODEL_DENSE_UNITS_2: String(aiModel.denseUnits2),
    AI_MODEL_TWO_HEAD_ENABLED: String(aiModel.twoHeadEnabled),
    AI_MODEL_BALANCED_MINIBATCHES: String(aiModel.balancedMinibatches),
    AI_MODEL_LABEL_DEADZONE_PNL: String(aiModel.labelDeadzonePnl),
    AI_MODEL_LABEL_MODE: aiModel.labelMode,
    AI_MODEL_CALIBRATION_ENABLED: String(aiModel.calibrationEnabled),
    AI_MODEL_MIN_SETTLED_TRADES: String(aiModel.minSettledTrades),
    AI_MODEL_CONFIDENCE_THRESHOLD: String(aiModel.confidenceThreshold),
    AI_MODEL_BLOCK_PREDICTED_LOSSES: String(aiModel.blockPredictedLosses),
    AI_MODEL_TRAIN_PRED_WIN_ONLY: String(aiModel.trainPredWinOnly),
    AI_MODEL_DECISION_MULTIPLIER: String(aiModel.aiDecisionMultiplier),
    AI_MODEL_LOSS_DECISION_MULTIPLIER: String(aiModel.aiLossDecisionMultiplier),
    AI_MODEL_SHADOW_GATE_LOGGING: String(aiModel.shadowGateLoggingEnabled),
    AI_MODEL_PROMOTION_HOLDOUT_CHECKPOINT: String(
      aiModel.promotionHoldoutCheckpointEnabled,
    ),
    AI_MODEL_PROMOTION_HOLDOUT_THRESHOLD: String(
      aiModel.promotionHoldoutThreshold,
    ),
    AI_MODEL_PROMOTION_HOLDOUT_MAX_FP: String(aiModel.promotionHoldoutMaxFp),
    AI_TRAINING_SYNTHETIC_JSONL: aiModel.trainingSyntheticJsonl,
    AI_MODEL_DISABLE_FEATURE_GROUPS: featureToggles.disableFeatureGroups,
    AI_MODEL_DISABLE_FEATURES: featureToggles.disableFeatures,
  };
  const synMax = optionalEnvInt("AI_TRAINING_SYNTHETIC_MAX_ROWS");
  if (synMax !== null) {
    env.AI_TRAINING_SYNTHETIC_MAX_ROWS = String(synMax);
  }
  return env;
}

export function buildGruTrainingConfigSnapshot(
  capturedAt: string = new Date().toISOString(),
): GruTrainingConfigSnapshot {
  ensureDefaultDisableFeatureGroupsEnv();
  const aiModel = buildAiModelConfigFromEnv();
  const disabledFeatureNames = listDisabledAiFeatureNames();
  const enabledFeatureNames = listEnabledAiFeatureNames();
  const featureToggles = {
    disableFeatureGroups:
      process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] ??
      DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS,
    disableFeatures:
      process.env["AI_MODEL_DISABLE_FEATURES"] ??
      DEFAULT_AI_MODEL_DISABLE_FEATURES,
    disabledFeatureNames,
    enabledFeatureNames,
  };
  return {
    schemaVersion: GRU_TRAINING_CONFIG_SNAPSHOT_SCHEMA_VERSION,
    capturedAt,
    aiModel,
    featureToggles,
    envRestore: buildGruTrainingEnvRestore(aiModel, featureToggles),
    restoreNotes: [
      "Set envRestore in functions/.env (or export before train) to match this run.",
      "Older archives may use AI_MODEL_BLOCK_IN_BAND_LOSSES / AI_MODEL_TRAIN_IN_BAND_ONLY; run envRestore through normalizeLegacyAiModelEnvRestore() before copying.",
      "Re-run: cd functions && npm run train:gru -- --i=1 --save (add --random and the same trainingSeed per runContext for multi-seed sweeps).",
      "When modelStoragePrefix is not 'not-persisted', inference loads weights from that GCS prefix; re-training reproduces weights only with the same data, seed, and TensorFlow backend.",
      "Normalization and calibration live in Storage metadata.json for persisted models.",
    ],
  };
}

export function buildGruTrainingDataSourcesSnapshot(args: {
  trainingSyntheticJsonl: string;
  load: {
    realSettledCount: number;
    syntheticCount: number;
    syntheticPath: string | null;
    syntheticCapped: boolean;
    externalTradesExcluded?: number;
    trades: { length: number };
  };
}): GruTrainingDataSourcesSnapshot {
  return {
    trainingSyntheticJsonl: args.trainingSyntheticJsonl,
    trainingSyntheticMaxRows: optionalEnvInt("AI_TRAINING_SYNTHETIC_MAX_ROWS"),
    syntheticPathUsed: args.load.syntheticPath,
    syntheticCapped: args.load.syntheticCapped,
    realSettledCount: args.load.realSettledCount,
    syntheticCount: args.load.syntheticCount,
    mergedSettledCount: args.load.trades.length,
    externalTradesExcluded: args.load.externalTradesExcluded ?? 0,
  };
}

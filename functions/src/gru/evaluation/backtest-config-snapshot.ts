import type { AiModelConfig } from "../../config/types";
import type { AiModelRunSummary } from "../../types";
import type { LoadedInferenceModel } from "../models/inference";
import type { GruBacktestResult } from "./backtest";
import {
  buildGruTrainingConfigSnapshot,
  type GruTrainingConfigSnapshot,
} from "../training/training-config-snapshot";

export const GRU_BACKTEST_CONFIG_SNAPSHOT_SCHEMA_VERSION = 1;

export interface GruBacktestCliSnapshot {
  oos: boolean;
  limit: number | null;
  /** Threshold used for metrics (CLI override or config default). */
  confidenceThreshold: number;
  thresholdOverridden: boolean;
}

export interface GruBacktestSliceSnapshot {
  settledRowsAfterDeadzone: number;
  minSequenceIndex: number;
  sequencesEvaluated: number;
  oos: boolean;
  limit: number | null;
}

export interface GruBacktestModelSnapshot {
  modelVersion: string;
  modelStoragePrefix: string;
  sequenceLength: number;
  featureCount: number;
  features: string[];
  calibrationTemperature: number;
  /** Row from `bot/aiModel` when available. */
  trainingRunSummary?: Pick<
    AiModelRunSummary,
    | "trainedAt"
    | "trainingSeed"
    | "tensorflowBackend"
    | "recommendedValThreshold"
    | "checkpointSelectionEpoch"
  >;
}

export interface GruBacktestConfigSnapshot {
  schemaVersion: typeof GRU_BACKTEST_CONFIG_SNAPSHOT_SCHEMA_VERSION;
  capturedAt: string;
  /** Same env/feature map as training — required for fair backtest parity. */
  trainingConfig: GruTrainingConfigSnapshot;
  model: GruBacktestModelSnapshot;
  cli: GruBacktestCliSnapshot;
  slice: GruBacktestSliceSnapshot;
  restoreNotes: string[];
}

export function buildGruBacktestArchivePayload(args: {
  capturedAt: string;
  aiCfg: AiModelConfig;
  loaded: LoadedInferenceModel;
  modelStoragePrefix: string;
  features: string[];
  trainingRunSummary?: AiModelRunSummary | null;
  cli: GruBacktestCliSnapshot;
  slice: GruBacktestSliceSnapshot;
  result: GruBacktestResult;
}): {
  generatedAt: string;
  backtestConfig: GruBacktestConfigSnapshot;
  restore: {
    modelVersion: string;
    modelStoragePrefix: string;
    confidenceThreshold: number;
    envRestore: Record<string, string>;
    cliFlags: string[];
  };
  result: GruBacktestResult;
} {
  const trainingConfig = buildGruTrainingConfigSnapshot(args.capturedAt);
  const backtestConfig: GruBacktestConfigSnapshot = {
    schemaVersion: GRU_BACKTEST_CONFIG_SNAPSHOT_SCHEMA_VERSION,
    capturedAt: args.capturedAt,
    trainingConfig,
    model: {
      modelVersion: args.loaded.modelVersion,
      modelStoragePrefix: args.modelStoragePrefix,
      sequenceLength: args.loaded.sequenceLength,
      featureCount: args.loaded.featureCount,
      features: [...args.features],
      calibrationTemperature: args.loaded.calibrationTemperature,
      trainingRunSummary: args.trainingRunSummary
        ? {
            trainedAt: args.trainingRunSummary.trainedAt,
            trainingSeed: args.trainingRunSummary.trainingSeed,
            tensorflowBackend: args.trainingRunSummary.tensorflowBackend,
            recommendedValThreshold:
              args.trainingRunSummary.recommendedValThreshold,
            checkpointSelectionEpoch:
              args.trainingRunSummary.checkpointSelectionEpoch,
          }
        : undefined,
    },
    cli: args.cli,
    slice: args.slice,
    restoreNotes: [
      "Match trainingConfig.envRestore before re-training; backtest reads the persisted GCS model from modelStoragePrefix.",
      "Re-run: cd functions && npm run backtest -- [--oos] [--threshold=N] [--limit=N]",
      "Use the same AI_MODEL_DISABLE_FEATURE_GROUPS / AI_MODEL_DISABLE_FEATURES as the training run that produced the artifact.",
    ],
  };

  const cliFlags: string[] = [];
  if (args.cli.oos) cliFlags.push("--oos");
  if (args.cli.thresholdOverridden) {
    cliFlags.push(`--threshold=${args.cli.confidenceThreshold}`);
  }
  if (args.cli.limit !== null) cliFlags.push(`--limit=${args.cli.limit}`);

  return {
    generatedAt: args.capturedAt,
    backtestConfig,
    restore: {
      modelVersion: args.loaded.modelVersion,
      modelStoragePrefix: args.modelStoragePrefix,
      confidenceThreshold: args.cli.confidenceThreshold,
      envRestore: trainingConfig.envRestore,
      cliFlags,
    },
    result: args.result,
  };
}

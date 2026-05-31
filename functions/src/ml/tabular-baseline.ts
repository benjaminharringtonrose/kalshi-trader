import * as path from "path";
import { promises as fs } from "fs";
import * as tfTypes from "@tensorflow/tfjs";
import { buildAiModelConfigFromEnv } from "../config";
import { loadSettledTradesForGruTraining } from "./training-data";
import {
  buildSequenceDataset,
  ensureDefaultDisableFeatureGroupsEnv,
  evaluateBinaryMetrics,
  type AiFeatureNormalization,
  type AiFeatureName,
} from "./gru-features";
import { loadTensorflow } from "./tf-runtime";
import {
  applyTemperatureToProb,
  calibrateTemperatureScaling,
  confusionAtThreshold,
} from "./loss-metrics";
import { createLogger } from "../utils/logger";

const log = createLogger("tabular-baseline");

export const TABULAR_BASELINE_DIR = path.join(
  process.cwd(),
  ".tabular-baseline",
);

export interface TabularBaselineArtifact {
  modelVersion: string;
  featureNames: readonly AiFeatureName[];
  normalization: AiFeatureNormalization;
  calibrationTemperature: number;
  denseUnits: number;
  trainedAt: string;
}

function extractLastStepRows(
  xs: number[][][],
): number[][] {
  return xs.map((seq) => seq[seq.length - 1]!);
}

function buildTabularModel(
  tf: typeof tfTypes,
  featureCount: number,
  denseUnits: number,
): tfTypes.LayersModel {
  const input = tf.input({ shape: [featureCount] });
  let x = tf.layers
    .dense({ units: denseUnits, activation: "relu" })
    .apply(input) as tfTypes.SymbolicTensor;
  x = tf.layers.dropout({ rate: 0.2 }).apply(x) as tfTypes.SymbolicTensor;
  x = tf.layers
    .dense({ units: Math.max(4, Math.floor(denseUnits / 2)), activation: "relu" })
    .apply(x) as tfTypes.SymbolicTensor;
  const output = tf.layers
    .dense({ units: 1, activation: "sigmoid" })
    .apply(x) as tfTypes.SymbolicTensor;
  const model = tf.model({ inputs: input, outputs: output });
  model.compile({
    optimizer: tf.train.adam(buildAiModelConfigFromEnv().learningRate),
    loss: "binaryCrossentropy",
    metrics: ["accuracy"],
  });
  return model;
}

export async function trainTabularBaseline(args?: {
  modelVersion?: string;
}): Promise<TabularBaselineArtifact> {
  ensureDefaultDisableFeatureGroupsEnv();
  const aiCfg = buildAiModelConfigFromEnv();
  const { tf } = await loadTensorflow();
  const trainingLoad = await loadSettledTradesForGruTraining();
  const dataset = buildSequenceDataset({
    settledTrades: trainingLoad.trades,
    sequenceLength: aiCfg.sequenceLength,
    validationSplit: aiCfg.validationSplit,
    labelDeadzonePnl: aiCfg.labelDeadzonePnl,
    labelMode: aiCfg.labelMode,
    trainInBandOnly: aiCfg.trainInBandOnly,
    confidenceLowerBound: aiCfg.confidenceLowerBound,
    confidenceUpperBound: aiCfg.confidenceUpperBound,
  });
  if (!dataset) {
    throw new Error("buildSequenceDataset returned null");
  }

  const trainX = extractLastStepRows(dataset.trainXs);
  const valX = extractLastStepRows(dataset.valXs);
  const featureCount = trainX[0]?.length ?? 0;
  if (featureCount === 0 || trainX.length < 4 || valX.length < 2) {
    throw new Error(
      `Insufficient tabular rows (train=${trainX.length}, val=${valX.length})`,
    );
  }

  const model = buildTabularModel(tf, featureCount, aiCfg.denseUnits);
  const trainXs = tf.tensor2d(trainX);
  const trainYs = tf.tensor2d(dataset.trainYs, [dataset.trainYs.length, 1]);
  const valXs = tf.tensor2d(valX);
  const valYs = tf.tensor2d(dataset.valYs, [dataset.valYs.length, 1]);

  await model.fit(trainXs, trainYs, {
    epochs: Math.min(aiCfg.epochs, 40),
    batchSize: aiCfg.batchSize,
    validationData: [valXs, valYs],
    verbose: 0,
  });

  const predRaw = model.predict(valXs) as tfTypes.Tensor;
  const rawProbs = Array.from(predRaw.dataSync());
  predRaw.dispose();
  tf.dispose([trainXs, trainYs, valXs, valYs]);

  const temperature = aiCfg.calibrationEnabled
    ? calibrateTemperatureScaling({ probs: rawProbs, labels: dataset.valYs })
    : 1;
  const calibrated = rawProbs.map((p) => applyTemperatureToProb(p, temperature));
  const metrics = evaluateBinaryMetrics(
    calibrated,
    dataset.valYs,
    aiCfg.promotionHoldoutThreshold,
  );
  const conf = confusionAtThreshold(
    calibrated,
    dataset.valYs,
    aiCfg.promotionHoldoutThreshold,
  );

  const trainedAt = new Date().toISOString();
  const modelVersion =
    args?.modelVersion ??
    `tabular-${trainedAt.slice(0, 10)}-${Math.random().toString(16).slice(2, 10)}`;

  const artifact: TabularBaselineArtifact = {
    modelVersion,
    featureNames: dataset.featureNames,
    normalization: dataset.normalization,
    calibrationTemperature: temperature,
    denseUnits: aiCfg.denseUnits,
    trainedAt,
  };

  const outDir = path.join(TABULAR_BASELINE_DIR, modelVersion);
  await fs.mkdir(outDir, { recursive: true });
  await model.save(`file://${outDir}`);
  await fs.writeFile(
    path.join(outDir, "metadata.json"),
    JSON.stringify(artifact, null, 2),
  );

  log.info("Tabular baseline trained", {
    modelVersion,
    valAuc: metrics.auc.toFixed(4),
    tp: conf.tp,
    fp: conf.fp,
    threshold: aiCfg.promotionHoldoutThreshold,
    trainRows: trainX.length,
    valRows: valX.length,
  });

  return artifact;
}

export async function loadTabularBaseline(
  modelVersion?: string,
): Promise<{
  artifact: TabularBaselineArtifact;
  model: tfTypes.LayersModel;
} | null> {
  const { tf } = await loadTensorflow();
  let version = modelVersion;
  if (!version) {
    try {
      const latestPath = path.join(TABULAR_BASELINE_DIR, "latest.json");
      const latest = JSON.parse(await fs.readFile(latestPath, "utf8")) as {
        modelVersion: string;
      };
      version = latest.modelVersion;
    } catch {
      return null;
    }
  }
  const dir = path.join(TABULAR_BASELINE_DIR, version);
  const metaPath = path.join(dir, "metadata.json");
  const artifact = JSON.parse(
    await fs.readFile(metaPath, "utf8"),
  ) as TabularBaselineArtifact;
  const model = (await tf.loadLayersModel(
    `file://${path.join(dir, "model.json")}`,
  )) as tfTypes.LayersModel;
  return { artifact, model };
}

export async function predictTabularBatch(args: {
  model: tfTypes.LayersModel;
  rows: number[][];
  calibrationTemperature: number;
}): Promise<number[]> {
  const { tf } = await loadTensorflow();
  if (args.rows.length === 0) return [];
  const xs = tf.tensor2d(args.rows);
  const pred = args.model.predict(xs) as tfTypes.Tensor;
  const raw = Array.from(pred.dataSync());
  xs.dispose();
  pred.dispose();
  return raw.map((p) =>
    applyTemperatureToProb(p, args.calibrationTemperature),
  );
}

import * as os from "os";
import * as path from "path";
import { promises as fs } from "fs";
import * as tfTypes from "@tensorflow/tfjs";
import { v4 as uuidv4 } from "uuid";
import * as admin from "firebase-admin";
import { buildAiModelConfigFromEnv } from "../config";
import { ensureAdminApp } from "../utils/firebase-admin-init";
import type { AiModelRunSummary, AiModelStatus, TradeRecord } from "../types";
import {
  addAiModelRun,
  loadAiModelStatus,
  loadTrades,
  saveAiModelStatus,
} from "../persistence/firestore-persistence";
import { createLogger } from "../utils/logger";
import {
  buildSequenceDataset,
  evaluateBinaryMetrics,
  type AiFeatureNormalization,
} from "./lstm-features";
import { loadTensorflow } from "./tf-runtime";

const log = createLogger("lstm-trainer");

const MODEL_ROOT_PREFIX = "ai-models/lstm";

export interface TrainLstmOptions {
  source: "manual" | "scheduled";
  persistModelToStorage?: boolean;
}

export interface TrainLstmResult {
  status: "trained" | "skipped" | "failed";
  reason?: string;
  run?: AiModelRunSummary;
}

interface PersistedModelMetadata {
  modelVersion: string;
  sequenceLength: number;
  features: string[];
  normalization: AiFeatureNormalization;
}

function lastValue(v: unknown): number {
  if (Array.isArray(v))
    return typeof v[v.length - 1] === "number"
      ? (v[v.length - 1] as number)
      : 0;
  return typeof v === "number" ? v : 0;
}

async function ensureTmpDir(dir: string): Promise<void> {
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
}

async function saveModelArtifactsPortable(args: {
  tf: typeof tfTypes;
  model: tfTypes.LayersModel;
  localDir: string;
  backend: "tfjs-node" | "tfjs";
}): Promise<void> {
  const { tf, model, localDir, backend } = args;
  if (backend === "tfjs-node") {
    await model.save(`file://${localDir}`);
    return;
  }

  let capturedArtifacts: tfTypes.io.ModelArtifacts | null = null;
  const weightDataBytes = (wd: tfTypes.io.WeightData | undefined): number => {
    if (!wd) return 0;
    if (Array.isArray(wd)) {
      return wd.reduce((sum, part) => sum + part.byteLength, 0);
    }
    return wd.byteLength;
  };
  await model.save(
    tf.io.withSaveHandler(async (artifacts) => {
      capturedArtifacts = artifacts;
      return {
        modelArtifactsInfo: {
          dateSaved: new Date(),
          modelTopologyType: "JSON",
          modelTopologyBytes: JSON.stringify(artifacts.modelTopology ?? {})
            .length,
          weightDataBytes: weightDataBytes(artifacts.weightData),
        },
      };
    }),
  );
  if (!capturedArtifacts) {
    throw new Error("Failed to capture model artifacts from tfjs save handler");
  }
  const artifacts = capturedArtifacts as tfTypes.io.ModelArtifacts;
  if (!artifacts.weightSpecs || !artifacts.weightData) {
    throw new Error("Model artifacts missing weights for portable save");
  }

  const modelJson = {
    format: "layers-model",
    generatedBy: "tensorflowjs-portable-save",
    convertedBy: null,
    modelTopology: artifacts.modelTopology,
    weightsManifest: [
      {
        paths: ["weights.bin"],
        weights: artifacts.weightSpecs,
      },
    ],
  };

  await fs.writeFile(
    path.join(localDir, "model.json"),
    JSON.stringify(modelJson),
    "utf8",
  );
  const weightBuffer = Array.isArray(artifacts.weightData)
    ? Buffer.concat(
        artifacts.weightData.map((a) => Buffer.from(new Uint8Array(a))),
      )
    : Buffer.from(new Uint8Array(artifacts.weightData));
  await fs.writeFile(path.join(localDir, "weights.bin"), weightBuffer);
}

async function uploadModelDirectory(args: {
  localDir: string;
  modelVersion: string;
}): Promise<string> {
  const projectId = ensureAdminApp();
  const configured = admin.app().options.storageBucket;
  const candidates = [
    process.env["FIREBASE_STORAGE_BUCKET"],
    process.env["GCLOUD_STORAGE_BUCKET"],
    process.env["STORAGE_BUCKET"],
    typeof configured === "string" ? configured : undefined,
    `${projectId}.appspot.com`,
    `${projectId}.firebasestorage.app`,
  ].filter((x): x is string => !!x && x.trim().length > 0);

  let bucket = admin
    .storage()
    .bucket(candidates[0] ?? `${projectId}.appspot.com`);
  let resolvedBucketName: string | null = null;
  for (const name of [...new Set(candidates)]) {
    const probe = admin.storage().bucket(name);
    try {
      const [exists] = await probe.exists();
      if (exists) {
        bucket = probe;
        resolvedBucketName = name;
        break;
      }
    } catch {
      // Try next candidate bucket name.
    }
  }
  if (!resolvedBucketName) {
    throw new Error(
      `No accessible Cloud Storage bucket found. Set FIREBASE_STORAGE_BUCKET. Tried: ${[
        ...new Set(candidates),
      ].join(", ")}`,
    );
  }
  const files = await fs.readdir(args.localDir);
  const versionPrefix = `${MODEL_ROOT_PREFIX}/runs/${args.modelVersion}`;
  const latestPrefix = `${MODEL_ROOT_PREFIX}/latest`;
  await Promise.all(
    files.map(async (name) => {
      const src = path.join(args.localDir, name);
      await bucket.upload(src, {
        destination: `${versionPrefix}/${name}`,
        metadata: { cacheControl: "no-cache" },
      });
      await bucket.upload(src, {
        destination: `${latestPrefix}/${name}`,
        metadata: { cacheControl: "no-cache" },
      });
    }),
  );
  return latestPrefix;
}

export async function trainAndPersistLstmModel(
  options: TrainLstmOptions,
): Promise<TrainLstmResult> {
  const aiCfg = buildAiModelConfigFromEnv();
  const persistModelToStorage = options.persistModelToStorage ?? true;
  if (!aiCfg.enabled) {
    return { status: "skipped", reason: "AI model disabled by config" };
  }
  try {
    const trades = await loadTrades();
    const settledTrades = trades.filter(
      (t) => t.status === "settled" && t.pnl !== null,
    );
    if (settledTrades.length < aiCfg.minSettledTrades) {
      const reason = `Need at least ${aiCfg.minSettledTrades} settled trades (have ${settledTrades.length})`;
      await updateStatusOnSkip(reason);
      return { status: "skipped", reason };
    }

    const dataset = buildSequenceDataset({
      settledTrades: settledTrades as TradeRecord[],
      sequenceLength: aiCfg.sequenceLength,
      validationSplit: aiCfg.validationSplit,
    });
    if (!dataset) {
      const reason = "Insufficient data after sequence construction";
      await updateStatusOnSkip(reason);
      return { status: "skipped", reason };
    }

    const { tf, backend } = await loadTensorflow();
    log.info("Training LSTM model", {
      backend,
      trainSamples: dataset.trainXs.length,
      valSamples: dataset.valXs.length,
      sequenceLength: dataset.sequenceLength,
      lstmUnits: aiCfg.lstmUnits,
      denseUnits: aiCfg.denseUnits,
      dropoutRate: aiCfg.dropoutRate,
    });
    const trainPos = dataset.trainYs.reduce(
      (sum, y) => sum + (y > 0 ? 1 : 0),
      0,
    );
    const trainNeg = dataset.trainYs.length - trainPos;
    const classWeight =
      aiCfg.autoClassWeight && trainPos > 0 && trainNeg > 0
        ? { 0: Math.max(1, trainPos / trainNeg), 1: 1 }
        : undefined;
    log.info("LSTM class-balance summary", {
      trainPos,
      trainNeg,
      autoClassWeight: aiCfg.autoClassWeight,
      classWeightNeg: classWeight?.[0] ?? 1,
    });
    const featureCount = dataset.featureNames.length;
    const model = tf.sequential({
      layers: [
        tf.layers.lstm({
          units: aiCfg.lstmUnits,
          inputShape: [dataset.sequenceLength, featureCount],
          returnSequences: false,
        }),
        tf.layers.dropout({ rate: aiCfg.dropoutRate }),
        tf.layers.dense({ units: aiCfg.denseUnits, activation: "relu" }),
        tf.layers.dense({ units: 1, activation: "sigmoid" }),
      ],
    });
    model.compile({
      optimizer: tf.train.adam(aiCfg.learningRate),
      loss: "binaryCrossentropy",
      metrics: ["accuracy"],
    });

    const trainXs = tf.tensor3d(dataset.trainXs);
    const trainYs = tf.tensor2d(dataset.trainYs, [dataset.trainYs.length, 1]);
    const valXs = tf.tensor3d(dataset.valXs);
    const valYs = tf.tensor2d(dataset.valYs, [dataset.valYs.length, 1]);

    const fmtMetric = (n: number | undefined): string =>
      typeof n === "number" && Number.isFinite(n) ? n.toFixed(4) : "n/a";
    let bestValLoss = Number.POSITIVE_INFINITY;
    let bestEpoch = 0;
    let bestWeights: tfTypes.Tensor[] | null = null;
    const callbacks: tfTypes.CustomCallbackArgs[] = [
      {
        onEpochEnd: async (epoch, logs) => {
          const valLoss = logs?.val_loss;
          if (typeof valLoss === "number" && Number.isFinite(valLoss)) {
            if (valLoss < bestValLoss) {
              if (bestWeights) tf.dispose(bestWeights);
              bestWeights = model.getWeights().map((w) => w.clone());
              bestValLoss = valLoss;
              bestEpoch = epoch + 1;
              log.info("LSTM best checkpoint updated", {
                epoch: bestEpoch,
                valLoss: fmtMetric(valLoss),
              });
            }
          }
          log.info("LSTM epoch complete", {
            epoch: epoch + 1,
            epochs: aiCfg.epochs,
            loss: fmtMetric(logs?.loss),
            accuracy: fmtMetric(logs?.acc ?? logs?.accuracy),
            valLoss: fmtMetric(logs?.val_loss),
            valAccuracy: fmtMetric(logs?.val_acc ?? logs?.val_accuracy),
          });
        },
      },
    ];
    // NOTE: tfjs (JS backend) callback binding for earlyStopping is unstable here,
    // so we log every epoch and rely on configured epoch count for now.

    const history = await model.fit(trainXs, trainYs, {
      epochs: aiCfg.epochs,
      batchSize: aiCfg.batchSize,
      validationData: [valXs, valYs],
      verbose: 0,
      callbacks,
      classWeight,
    });

    if (bestWeights && bestEpoch > 0) {
      model.setWeights(bestWeights);
      tf.dispose(bestWeights);
      bestWeights = null;
      log.info("Restored best model weights", {
        bestEpoch,
        bestValLoss: fmtMetric(bestValLoss),
      });
    }

    const valPred = model.predict(valXs) as import("@tensorflow/tfjs").Tensor;
    const probs = Array.from(await valPred.data());
    const metrics = evaluateBinaryMetrics(probs, dataset.valYs, 0.5);
    const runId = uuidv4();
    const modelVersion = `${new Date().toISOString().slice(0, 10)}-${runId.slice(0, 8)}`;
    const trainedAt = new Date().toISOString();
    let modelStoragePrefix = "not-persisted";
    let tmpDir: string | null = null;
    if (persistModelToStorage) {
      tmpDir = path.join(os.tmpdir(), `lstm-model-${runId}`);
      await ensureTmpDir(tmpDir);
      await saveModelArtifactsPortable({
        tf,
        model,
        localDir: tmpDir,
        backend,
      });
      const metadata: PersistedModelMetadata = {
        modelVersion,
        sequenceLength: dataset.sequenceLength,
        features: [...dataset.featureNames],
        normalization: dataset.normalization,
      };
      await fs.writeFile(
        path.join(tmpDir, "metadata.json"),
        JSON.stringify(metadata, null, 2),
        "utf8",
      );
      modelStoragePrefix = await uploadModelDirectory({
        localDir: tmpDir,
        modelVersion,
      });
    }

    const run: AiModelRunSummary = {
      runId,
      modelVersion,
      modelStoragePrefix,
      source: options.source,
      trainedAt,
      sequenceLength: dataset.sequenceLength,
      features: [...dataset.featureNames],
      trainSamples: dataset.trainXs.length,
      valSamples: dataset.valXs.length,
      settledTradesUsed: dataset.settledTradesUsed,
      classBalanceWinRate: dataset.classBalanceWinRate,
      valLoss: lastValue(history.history["val_loss"]),
      valAccuracy: metrics.accuracy,
      valAuc: metrics.auc,
      valPrecision: metrics.precision,
      valRecall: metrics.recall,
    };

    if (persistModelToStorage) {
      await addAiModelRun(run);
      await saveAiModelStatus({
        enabled: true,
        latest: run,
        lastError: null,
      });
    }

    tf.dispose([trainXs, trainYs, valXs, valYs, valPred]);
    model.dispose();
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
    return { status: "trained", run };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    await saveAiModelStatus({
      enabled: aiCfg.enabled,
      latest: (await loadAiModelStatus())?.latest ?? null,
      lastError: reason,
    });
    log.error("LSTM training failed", { error: reason });
    return { status: "failed", reason };
  }
}

async function updateStatusOnSkip(reason: string): Promise<void> {
  const aiCfg = buildAiModelConfigFromEnv();
  const prev = await loadAiModelStatus();
  const status: AiModelStatus = {
    enabled: aiCfg.enabled,
    latest: prev?.latest ?? null,
    lastError: reason,
  };
  await saveAiModelStatus(status);
}

import * as os from "os";
import * as path from "path";
import { promises as fs } from "fs";
import * as tfTypes from "@tensorflow/tfjs";
import * as admin from "firebase-admin";
import type { Bucket, File } from "@google-cloud/storage";
import type { Signal, TradeRecord } from "../../types";
import { config } from "../../config";
import { loadAiModelStatus } from "../../services/firestore-service";
import { ensureAdminApp } from "../../utils/firebase-admin-init";
import { createLogger } from "../../utils/logger";
import {
  buildSignalFeatureVector,
  buildTradeFeatureVector,
  ensureDefaultDisableFeatureGroupsEnv,
  normalizeFeatureVector,
  type AiFeatureNormalization,
} from "../training/features";
import { loadTensorflow } from "./tf-runtime";
import { applyTemperatureToProb } from "../evaluation/loss-metrics";

interface PersistedModelMetadata {
  modelVersion: string;
  sequenceLength: number;
  features: string[];
  normalization: AiFeatureNormalization;
  calibrationTemperature?: number;
}

export interface LoadedInferenceModel {
  modelVersion: string;
  sequenceLength: number;
  featureCount: number;
  normalization: AiFeatureNormalization;
  tf: Awaited<ReturnType<typeof loadTensorflow>>["tf"];
  model: tfTypes.LayersModel;
  calibrationTemperature: number;
}

let cachedModel: LoadedInferenceModel | null = null;
const log = createLogger("gru-inference");
let resolvedBucket: Bucket | null = null;

async function getModelBucket(): Promise<Bucket> {
  if (resolvedBucket) return resolvedBucket;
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

  for (const name of [...new Set(candidates)]) {
    const probe = admin.storage().bucket(name);
    try {
      const [exists] = await probe.exists();
      if (exists) {
        resolvedBucket = probe;
        return probe;
      }
    } catch {
      // Try next candidate bucket name.
    }
  }

  throw new Error(
    `No accessible Cloud Storage bucket found for AI model inference. Set FIREBASE_STORAGE_BUCKET. Tried: ${[
      ...new Set(candidates),
    ].join(", ")}`,
  );
}

async function downloadLatestModelFiles(
  prefix: string,
  localDir: string,
): Promise<void> {
  const bucket = await getModelBucket();
  const [files] = await bucket.getFiles({ prefix });
  const named = files.filter((f: File) => !f.name.endsWith("/"));
  if (named.length === 0) {
    throw new Error(`No model files found in storage prefix: ${prefix}`);
  }
  await fs.rm(localDir, { recursive: true, force: true });
  await fs.mkdir(localDir, { recursive: true });
  await Promise.all(
    named.map(async (file: File) => {
      const name = file.name.split("/").pop();
      if (!name) return;
      await file.download({ destination: path.join(localDir, name) });
    }),
  );
}

/**
 * Latest persisted GRU from Firestore `aiModelStatus` + GCS (same artifact as live inference).
 * For offline scripts (backtest, analysis) that need the graph and normalization metadata.
 */
export async function loadLatestGruInferenceModel(): Promise<LoadedInferenceModel | null> {
  return loadModelFromStatus();
}

async function loadModelFromStatus(): Promise<LoadedInferenceModel | null> {
  const status = await loadAiModelStatus();
  const latest = status?.latest;
  if (!latest?.modelVersion || !latest.modelStoragePrefix) return null;
  if (cachedModel?.modelVersion === latest.modelVersion) return cachedModel;
  const { tf } = await loadTensorflow();
  const localDir = path.join(os.tmpdir(), `gru-infer-${latest.modelVersion}`);
  await downloadLatestModelFiles(latest.modelStoragePrefix, localDir);
  const metadataRaw = await fs.readFile(
    path.join(localDir, "metadata.json"),
    "utf8",
  );
  const metadata = JSON.parse(metadataRaw) as PersistedModelMetadata;
  const model = await loadPortableModel({
    tf,
    localDir,
    backend: (await loadTensorflow()).backend,
  });
  cachedModel = {
    modelVersion: metadata.modelVersion,
    sequenceLength: metadata.sequenceLength,
    featureCount: metadata.features.length,
    normalization: metadata.normalization,
    tf,
    model,
    calibrationTemperature:
      Number.isFinite(metadata.calibrationTemperature) &&
      (metadata.calibrationTemperature ?? 0) > 0
        ? (metadata.calibrationTemperature as number)
        : 1,
  };
  return cachedModel;
}

async function loadPortableModel(args: {
  tf: typeof tfTypes;
  localDir: string;
  backend: "tfjs-node" | "tfjs";
}): Promise<tfTypes.LayersModel> {
  const { tf, localDir, backend } = args;
  if (backend === "tfjs-node") {
    return tf.loadLayersModel(`file://${path.join(localDir, "model.json")}`);
  }
  const modelJsonRaw = await fs.readFile(
    path.join(localDir, "model.json"),
    "utf8",
  );
  const modelJson = JSON.parse(modelJsonRaw) as {
    modelTopology: tfTypes.io.ModelJSON["modelTopology"];
    weightsManifest?: Array<{
      paths: string[];
      weights: tfTypes.io.WeightsManifestEntry[];
    }>;
  };
  const firstManifest = modelJson.weightsManifest?.[0];
  if (!firstManifest || firstManifest.paths.length === 0) {
    throw new Error("Portable model missing weights manifest");
  }
  const weightsPath = path.join(localDir, firstManifest.paths[0]!);
  const weightsBuf = await fs.readFile(weightsPath);
  const handler = tf.io.fromMemory({
    modelTopology: modelJson.modelTopology,
    weightSpecs: firstManifest.weights,
    weightData: weightsBuf.buffer.slice(
      weightsBuf.byteOffset,
      weightsBuf.byteOffset + weightsBuf.byteLength,
    ),
  });
  return tf.loadLayersModel(handler);
}

function buildInferenceSequence(args: {
  recentTrades: TradeRecord[];
  signal: Signal;
  totalCost: number;
  contracts: number;
  createdAtIso: string;
  sequenceLength: number;
  featureCount: number;
  normalization: AiFeatureNormalization;
}): number[][] | null {
  const {
    recentTrades,
    signal,
    totalCost,
    contracts,
    createdAtIso,
    sequenceLength,
    featureCount,
    normalization,
  } = args;
  const alignFeatures = (row: number[]): number[] => {
    if (row.length === featureCount) return row;
    if (row.length > featureCount) return row.slice(0, featureCount);
    return [...row, ...new Array(featureCount - row.length).fill(0)];
  };
  const prior = [...recentTrades]
    .filter((t) => !!t.createdAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-(sequenceLength - 1))
    .map((t) =>
      normalizeFeatureVector(
        alignFeatures(buildTradeFeatureVector(t)),
        normalization,
      ),
    );
  const current = normalizeFeatureVector(
    alignFeatures(
      buildSignalFeatureVector({
        signal,
        totalCost,
        contracts,
        createdAtIso,
      }),
    ),
    normalization,
  );
  const seq = [...prior, current];
  if (seq.length < sequenceLength) return null;
  return seq.slice(-sequenceLength);
}

export interface TradeAiPrediction {
  aiPredWinProb: number;
  aiPredConfidence: number;
  aiPredLabel: "win" | "loss";
  aiModelVersion: string;
  aiPredAt: string;
}

export async function predictTradeOutcome(args: {
  signal: Signal;
  recentTrades: TradeRecord[];
  totalCost: number;
  contracts: number;
  createdAtIso: string;
}): Promise<TradeAiPrediction | null> {
  ensureDefaultDisableFeatureGroupsEnv();
  let loaded: LoadedInferenceModel | null = null;
  try {
    loaded = await loadModelFromStatus();
  } catch (error) {
    log.warn("AI inference unavailable; continuing without prediction", {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
  if (!loaded) {
    log.warn(
      "AI prediction skipped: no loadable model (check bot/aiModel and storage prefix)",
      {
        ticker: args.signal.ticker,
      },
    );
    return null;
  }
  const seq = buildInferenceSequence({
    ...args,
    sequenceLength: loaded.sequenceLength,
    featureCount: loaded.featureCount,
    normalization: loaded.normalization,
  });
  if (!seq) {
    const withCreatedAt = args.recentTrades.filter((t) => !!t.createdAt).length;
    const needPrior = Math.max(0, loaded.sequenceLength - 1);
    log.warn("AI prediction skipped: GRU sequence shorter than required", {
      ticker: args.signal.ticker,
      priorTimestepsAfterSort: withCreatedAt,
      priorTimestepsNeeded: needPrior,
      sequenceLength: loaded.sequenceLength,
      modelVersion: loaded.modelVersion,
    });
    return null;
  }

  const xs = loaded.tf.tensor3d(
    [seq],
    [1, loaded.sequenceLength, seq[0]!.length],
  );
  try {
    const predRaw = loaded.model.predict(xs);
    // Two-head checkpoints still only expose the win head here; the second head
    // is not combined into the live gate until a dedicated risk path exists.
    const pred = Array.isArray(predRaw)
      ? (predRaw[0] as tfTypes.Tensor)
      : (predRaw as tfTypes.Tensor);
    const predArray = await pred.data();
    const pRaw = Math.max(0, Math.min(1, predArray[0] ?? 0.5));
    const p = applyTemperatureToProb(pRaw, loaded.calibrationTemperature);
    const aiPredLabel =
      p >= config.aiModel.confidenceThreshold ? "win" : "loss";
    if (Array.isArray(predRaw)) {
      loaded.tf.dispose([xs, ...predRaw]);
    } else {
      loaded.tf.dispose([xs, pred]);
    }
    return {
      aiPredWinProb: p,
      aiPredConfidence: Math.max(p, 1 - p),
      aiPredLabel,
      aiModelVersion: loaded.modelVersion,
      aiPredAt: args.createdAtIso,
    };
  } catch (error) {
    log.warn("AI prediction failed during model.predict", {
      ticker: args.signal.ticker,
      modelVersion: loaded.modelVersion,
      error: error instanceof Error ? error.message : String(error),
    });
    loaded.tf.dispose(xs);
    return null;
  }
}

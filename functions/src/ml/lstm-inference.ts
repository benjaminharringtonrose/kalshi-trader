import * as os from "os";
import * as path from "path";
import { promises as fs } from "fs";
import * as tfTypes from "@tensorflow/tfjs";
import * as admin from "firebase-admin";
import type { Signal, TradeRecord } from "../types";
import { buildAiModelConfigFromEnv } from "../config";
import { loadAiModelStatus } from "../persistence/firestore-persistence";
import { ensureAdminApp } from "../utils/firebase-admin-init";
import {
  buildSignalFeatureVector,
  buildTradeFeatureVector,
  normalizeFeatureVector,
  type AiFeatureNormalization,
} from "./lstm-features";
import { loadTensorflow } from "./tf-runtime";

interface PersistedModelMetadata {
  modelVersion: string;
  sequenceLength: number;
  features: string[];
  normalization: AiFeatureNormalization;
}

interface LoadedInferenceModel {
  modelVersion: string;
  sequenceLength: number;
  normalization: AiFeatureNormalization;
  tf: Awaited<ReturnType<typeof loadTensorflow>>["tf"];
  model: import("@tensorflow/tfjs").LayersModel;
}

let cachedModel: LoadedInferenceModel | null = null;

async function downloadLatestModelFiles(prefix: string, localDir: string): Promise<void> {
  ensureAdminApp();
  const bucket = admin.storage().bucket();
  const [files] = await bucket.getFiles({ prefix });
  const named = files.filter((f) => !f.name.endsWith("/"));
  if (named.length === 0) {
    throw new Error(`No model files found in storage prefix: ${prefix}`);
  }
  await fs.rm(localDir, { recursive: true, force: true });
  await fs.mkdir(localDir, { recursive: true });
  await Promise.all(
    named.map(async (file) => {
      const name = file.name.split("/").pop();
      if (!name) return;
      await file.download({ destination: path.join(localDir, name) });
    }),
  );
}

async function loadModelFromStatus(): Promise<LoadedInferenceModel | null> {
  const status = await loadAiModelStatus();
  const latest = status?.latest;
  if (!latest?.modelVersion || !latest.modelStoragePrefix) return null;
  if (cachedModel?.modelVersion === latest.modelVersion) return cachedModel;
  const { tf } = await loadTensorflow();
  const localDir = path.join(os.tmpdir(), `lstm-infer-${latest.modelVersion}`);
  await downloadLatestModelFiles(latest.modelStoragePrefix, localDir);
  const metadataRaw = await fs.readFile(path.join(localDir, "metadata.json"), "utf8");
  const metadata = JSON.parse(metadataRaw) as PersistedModelMetadata;
  const model = await loadPortableModel({
    tf,
    localDir,
    backend: (await loadTensorflow()).backend,
  });
  cachedModel = {
    modelVersion: metadata.modelVersion,
    sequenceLength: metadata.sequenceLength,
    normalization: metadata.normalization,
    tf,
    model,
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
  const modelJsonRaw = await fs.readFile(path.join(localDir, "model.json"), "utf8");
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
  normalization: AiFeatureNormalization;
}): number[][] | null {
  const { recentTrades, signal, totalCost, contracts, createdAtIso, sequenceLength, normalization } =
    args;
  const prior = [...recentTrades]
    .filter((t) => !!t.createdAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-(sequenceLength - 1))
    .map((t) => normalizeFeatureVector(buildTradeFeatureVector(t), normalization));
  const current = normalizeFeatureVector(
    buildSignalFeatureVector({
      signal,
      totalCost,
      contracts,
      createdAtIso,
    }),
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
  const aiCfg = buildAiModelConfigFromEnv();
  if (!aiCfg.enabled) return null;
  const loaded = await loadModelFromStatus();
  if (!loaded) return null;
  const seq = buildInferenceSequence({
    ...args,
    sequenceLength: loaded.sequenceLength,
    normalization: loaded.normalization,
  });
  if (!seq) return null;

  const xs = loaded.tf.tensor3d([seq], [1, loaded.sequenceLength, seq[0]!.length]);
  const pred = loaded.model.predict(xs) as import("@tensorflow/tfjs").Tensor;
  const predArray = await pred.data();
  const p = Math.max(0, Math.min(1, predArray[0] ?? 0.5));
  loaded.tf.dispose([xs, pred]);
  return {
    aiPredWinProb: p,
    aiPredConfidence: Math.max(p, 1 - p),
    aiPredLabel: p >= aiCfg.confidenceThreshold ? "win" : "loss",
    aiModelVersion: loaded.modelVersion,
    aiPredAt: args.createdAtIso,
  };
}

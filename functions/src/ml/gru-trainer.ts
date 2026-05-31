import * as os from "os";
import * as path from "path";
import { inspect } from "node:util";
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
  saveAiModelStatus,
} from "../persistence/firestore-persistence";
import { buildGruTrainingDataSourcesSnapshot } from "./gru-training-config-snapshot";
import { replayEntryWinProbsForTrades } from "./gru-entry-prob-replay";
import { loadSettledTradesForGruTraining } from "./training-data";
import { createLogger } from "../utils/logger";
import {
  buildSequenceDataset,
  ensureDefaultDisableFeatureGroupsEnv,
  evaluateBinaryMetrics,
  type AiFeatureNormalization,
} from "./gru-features";
import { loadTensorflow } from "./tf-runtime";
import {
  applyTemperatureToProb,
  bestThresholdByTrustPnl,
  brierScoreFromArrays,
  calibrateTemperatureScaling,
  confusionAtThreshold,
  fpFnWeightedLoss,
  isBetterLossObjectivePickBest,
  isBetterPromotionHoldoutPick,
  prAucLoss,
  reliabilityByConfidenceBuckets,
  specificity,
  confidenceThresholdSweepGrid,
  thresholdSweepFromArrays,
  tpTnAmount,
  type LossObjectiveScores,
  type PromotionHoldoutScores,
} from "./loss-metrics";

const log = createLogger("gru-trainer");

const MODEL_ROOT_PREFIX = "ai-models/gru";

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export interface TrainGruOptions {
  source: "manual" | "scheduled";
  persistModelToStorage?: boolean;
  seed?: number;
}

export interface TrainGruResult {
  status: "trained" | "skipped" | "failed";
  reason?: string;
  run?: AiModelRunSummary;
}

interface PersistedModelMetadata {
  modelVersion: string;
  sequenceLength: number;
  features: string[];
  normalization: AiFeatureNormalization;
  calibrationTemperature?: number;
  /** JSON array of reliability bucket rows (metrics holdout). */
  valReliabilityBucketsJson?: string;
  /** JSON array of threshold sweep rows on in-bounds metrics holdout. */
  valThresholdSweepJson?: string;
  recommendedValThreshold?: number;
  recommendedValTrustPnl?: number;
}

function lastValue(v: unknown): number {
  if (Array.isArray(v))
    return typeof v[v.length - 1] === "number"
      ? (v[v.length - 1] as number)
      : 0;
  return typeof v === "number" ? v : 0;
}

function focalBinaryCrossEntropy(args: {
  tf: typeof tfTypes;
  gamma: number;
  alpha: number;
}): (yTrue: tfTypes.Tensor, yPred: tfTypes.Tensor) => tfTypes.Tensor {
  const { tf, gamma, alpha } = args;
  return (yTrue, yPred) =>
    tf.tidy(() => {
      const one = tf.scalar(1);
      const clipped = tf.clipByValue(yPred, 1e-7, 1 - 1e-7);
      const y = yTrue;
      const pT = tf.add(
        tf.mul(y, clipped),
        tf.mul(tf.sub(one, y), tf.sub(one, clipped)),
      );
      const alphaT = tf.add(
        tf.mul(y, alpha),
        tf.mul(tf.sub(one, y), 1 - alpha),
      );
      const modulating = tf.pow(tf.sub(one, pT), gamma);
      const ce = tf.neg(tf.log(pT));
      return tf.mean(tf.mul(alphaT, tf.mul(modulating, ce)));
    });
}

function oversampleMinorityClass(args: {
  xs: number[][][];
  ys: number[];
  pnls: number[];
}): { xs: number[][][]; ys: number[]; pnls: number[] } {
  const { xs, ys, pnls } = args;
  const posIdx: number[] = [];
  const negIdx: number[] = [];
  ys.forEach((y, i) => (y > 0 ? posIdx.push(i) : negIdx.push(i)));
  if (posIdx.length === 0 || negIdx.length === 0) return { xs, ys, pnls };
  const major = posIdx.length >= negIdx.length ? posIdx : negIdx;
  const minor = posIdx.length >= negIdx.length ? negIdx : posIdx;
  const outXs = [...xs];
  const outYs = [...ys];
  const outPnls = [...pnls];
  for (let i = minor.length; i < major.length; i++) {
    const srcIdx = minor[i % minor.length]!;
    outXs.push(xs[srcIdx]!);
    outYs.push(ys[srcIdx]!);
    outPnls.push(pnls[srcIdx]!);
  }
  return { xs: outXs, ys: outYs, pnls: outPnls };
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
  return versionPrefix;
}

export async function trainAndPersistGruModel(
  options: TrainGruOptions,
): Promise<TrainGruResult> {
  const aiCfg = buildAiModelConfigFromEnv();
  const persistModelToStorage = options.persistModelToStorage ?? true;
  const prevMathRandom = Math.random;
  const seeded =
    typeof options.seed === "number" && Number.isFinite(options.seed);
  const seedInt = seeded
    ? Math.max(1, Math.floor(Math.abs(options.seed!)) % 2_147_483_647)
    : null;
  if (!aiCfg.enabled) {
    return { status: "skipped", reason: "AI model disabled by config" };
  }
  ensureDefaultDisableFeatureGroupsEnv();
  try {
    if (seedInt !== null) {
      Math.random = createSeededRng(seedInt);
      log.info("GRU seed applied", { seed: seedInt });
    }
    const trainingLoad = await loadSettledTradesForGruTraining({
      trainingSyntheticJsonl: aiCfg.trainingSyntheticJsonl,
    });
    const settledTrades = trainingLoad.trades.filter(
      (t) => t.status === "settled" && t.pnl !== null,
    );
    log.info("GRU training trade sources", {
      merged: settledTrades.length,
      realSettled: trainingLoad.realSettledCount,
      synthetic: trainingLoad.syntheticCount,
      syntheticPath: trainingLoad.syntheticPath,
      syntheticCapped: trainingLoad.syntheticCapped,
    });
    if (settledTrades.length < aiCfg.minSettledTrades) {
      const reason = `Need at least ${aiCfg.minSettledTrades} settled trades (have ${settledTrades.length})`;
      await updateStatusOnSkip(reason);
      return { status: "skipped", reason };
    }

    let entryWinProbByTradeId: Map<string, number> | undefined;
    if (aiCfg.trainInBandOnly) {
      const replayed = await replayEntryWinProbsForTrades({
        settledTrades: settledTrades as TradeRecord[],
        sequenceLength: aiCfg.sequenceLength,
        labelDeadzonePnl: aiCfg.labelDeadzonePnl,
      });
      if (!replayed || replayed.size === 0) {
        const reason =
          "In-band training requires replayed entry probabilities from latest model";
        await updateStatusOnSkip(reason);
        return { status: "skipped", reason };
      }
      entryWinProbByTradeId = replayed;
    }

    const dataset = buildSequenceDataset({
      settledTrades: settledTrades as TradeRecord[],
      sequenceLength: aiCfg.sequenceLength,
      validationSplit: aiCfg.validationSplit,
      labelDeadzonePnl: aiCfg.labelDeadzonePnl,
      trainInBandOnly: aiCfg.trainInBandOnly,
      confidenceLowerBound: aiCfg.confidenceLowerBound,
      confidenceUpperBound: aiCfg.confidenceUpperBound,
      entryWinProbByTradeId,
      labelMode: aiCfg.labelMode,
    });
    if (!dataset) {
      const reason = aiCfg.trainInBandOnly
        ? "Insufficient in-band sequences after gate-band filter (need stored aiPredWinProb on label trades)"
        : "Insufficient data after sequence construction";
      await updateStatusOnSkip(reason);
      return { status: "skipped", reason };
    }

    log.info("GRU sequence dataset", {
      trainInBandOnly: aiCfg.trainInBandOnly,
      labelMode: aiCfg.labelMode,
      blockLabelWinToLossCount: dataset.blockLabelWinToLossCount,
      trainSequences: dataset.trainXs.length,
      valSequences: dataset.valXs.length,
      inBandSequenceExcludedCount: dataset.inBandSequenceExcludedCount,
      tradesWithStoredAiScore: dataset.tradesWithStoredAiScore,
      deadzoneExcludedCount: dataset.deadzoneExcludedCount,
      confidenceLowerBound: aiCfg.confidenceLowerBound,
      confidenceUpperBound: aiCfg.confidenceUpperBound,
    });

    const { tf, backend } = await loadTensorflow();
    if (seedInt !== null) {
      try {
        tf.util.shuffle = (
          array:
            | any[]
            | Float32Array<ArrayBufferLike>
            | Int32Array<ArrayBufferLike>
            | Uint32Array<ArrayBufferLike>,
        ) => {
          const rnd = createSeededRng(seedInt);
          for (let i = array.length - 1; i > 0; i--) {
            const j = Math.floor(rnd() * (i + 1));
            const tmp = array[i]!;
            array[i] = array[j]!;
            array[j] = tmp;
          }
        };
      } catch {
        // Continue even if tf util shuffle cannot be patched in this runtime.
      }
    }
    log.info("Training GRU model", {
      backend,
      trainSamples: dataset.trainXs.length,
      valSamples: dataset.valXs.length,
      sequenceLength: dataset.sequenceLength,
      gruUnits: aiCfg.gruUnits,
      denseUnits: aiCfg.denseUnits,
      denseUnits2: aiCfg.denseUnits2,
      dropoutRate: aiCfg.dropoutRate,
      useLayerNorm: aiCfg.useLayerNorm,
      twoHeadEnabled: aiCfg.twoHeadEnabled,
      labelDeadzonePnl: aiCfg.labelDeadzonePnl,
      trainInBandOnly: aiCfg.trainInBandOnly,
      labelMode: aiCfg.labelMode,
      deadzoneExcludedCount: dataset.deadzoneExcludedCount,
      blockLabelWinToLossCount: dataset.blockLabelWinToLossCount,
      inBandSequenceExcludedCount: dataset.inBandSequenceExcludedCount,
      tradesWithStoredAiScore: dataset.tradesWithStoredAiScore,
      objectiveCheckpointEveryNEpochs: aiCfg.objectiveCheckpointEveryNEpochs,
    });
    const trainPos = dataset.trainYs.reduce(
      (sum, y) => sum + (y > 0 ? 1 : 0),
      0,
    );
    const trainNeg = dataset.trainYs.length - trainPos;
    const autoLossClassWeight =
      aiCfg.autoClassWeight && trainPos > 0 && trainNeg > 0
        ? { 0: Math.max(1, trainPos / trainNeg), 1: 1 }
        : undefined;
    const classWeight = aiCfg.balancedMinibatches
      ? undefined
      : autoLossClassWeight
        ? { 0: autoLossClassWeight[0] * aiCfg.lossClassWeightMultiplier, 1: 1 }
        : aiCfg.lossClassWeightMultiplier !== 1
          ? { 0: aiCfg.lossClassWeightMultiplier, 1: 1 }
          : undefined;
    log.info("GRU class-balance summary", {
      trainPos,
      trainNeg,
      autoClassWeight: aiCfg.autoClassWeight,
      balancedMinibatches: aiCfg.balancedMinibatches,
      classWeightNeg: classWeight?.[0] ?? 1,
      focalLossGamma: aiCfg.focalLossGamma,
      focalLossAlpha: aiCfg.focalLossAlpha,
      lossObjectiveFpWeight: aiCfg.lossObjectiveFpWeight,
    });
    const featureCount = dataset.featureNames.length;
    const lossFn =
      aiCfg.focalLossGamma > 0
        ? focalBinaryCrossEntropy({
            tf,
            gamma: aiCfg.focalLossGamma,
            alpha: aiCfg.focalLossAlpha,
          })
        : "binaryCrossentropy";
    let model: tfTypes.LayersModel;
    if (aiCfg.twoHeadEnabled) {
      const input = tf.input({
        shape: [dataset.sequenceLength, featureCount],
      });
      const recurrent = tf.layers.gru({
        units: aiCfg.gruUnits,
        returnSequences: false,
        kernelInitializer: "glorotUniform",
        recurrentInitializer: "glorotUniform",
      });
      let trunk = recurrent.apply(input) as tfTypes.SymbolicTensor;
      if (aiCfg.useLayerNorm) {
        trunk = tf.layers
          .layerNormalization({ epsilon: 1e-6 })
          .apply(trunk) as tfTypes.SymbolicTensor;
      }
      trunk = tf.layers
        .dropout({ rate: aiCfg.dropoutRate })
        .apply(trunk) as tfTypes.SymbolicTensor;
      let shared = tf.layers
        .dense({ units: aiCfg.denseUnits, activation: "relu" })
        .apply(trunk) as tfTypes.SymbolicTensor;
      if (aiCfg.denseUnits2 > 0) {
        shared = tf.layers
          .dense({ units: aiCfg.denseUnits2, activation: "relu" })
          .apply(shared) as tfTypes.SymbolicTensor;
      }
      const winHead = tf.layers
        .dense({ units: 1, activation: "sigmoid", name: "winHead" })
        .apply(shared) as tfTypes.SymbolicTensor;
      const riskHead = tf.layers
        .dense({ units: 1, activation: "sigmoid", name: "riskHead" })
        .apply(shared) as tfTypes.SymbolicTensor;
      model = tf.model({ inputs: input, outputs: [winHead, riskHead] });
      const twoHeadLoss =
        aiCfg.focalLossGamma > 0
          ? [
              focalBinaryCrossEntropy({
                tf,
                gamma: aiCfg.focalLossGamma,
                alpha: aiCfg.focalLossAlpha,
              }),
              focalBinaryCrossEntropy({
                tf,
                gamma: aiCfg.focalLossGamma,
                alpha: aiCfg.focalLossAlpha,
              }),
            ]
          : ["binaryCrossentropy", "binaryCrossentropy"];
      model.compile({
        optimizer: tf.train.adam(aiCfg.learningRate),
        loss: twoHeadLoss,
        metrics: ["accuracy"],
      });
    } else {
      const seq = tf.sequential();
      seq.add(
        tf.layers.gru({
          units: aiCfg.gruUnits,
          inputShape: [dataset.sequenceLength, featureCount],
          returnSequences: false,
          kernelInitializer: "glorotUniform",
          recurrentInitializer: "glorotUniform",
        }),
      );
      if (aiCfg.useLayerNorm) {
        seq.add(tf.layers.layerNormalization({ epsilon: 1e-6 }));
      }
      seq.add(tf.layers.dropout({ rate: aiCfg.dropoutRate }));
      seq.add(tf.layers.dense({ units: aiCfg.denseUnits, activation: "relu" }));
      if (aiCfg.denseUnits2 > 0) {
        seq.add(
          tf.layers.dense({ units: aiCfg.denseUnits2, activation: "relu" }),
        );
      }
      seq.add(tf.layers.dense({ units: 1, activation: "sigmoid" }));
      seq.compile({
        optimizer: tf.train.adam(aiCfg.learningRate),
        loss: lossFn,
        metrics: ["accuracy"],
      });
      model = seq;
    }

    const balancedTrain = aiCfg.balancedMinibatches
      ? oversampleMinorityClass({
          xs: dataset.trainXs,
          ys: dataset.trainYs,
          pnls: dataset.trainPnls,
        })
      : {
          xs: dataset.trainXs,
          ys: dataset.trainYs,
          pnls: dataset.trainPnls,
        };
    log.info("GRU balanced-minibatch preprocessing", {
      enabled: aiCfg.balancedMinibatches,
      inputSamples: dataset.trainXs.length,
      outputSamples: balancedTrain.xs.length,
    });
    const trainXs = tf.tensor3d(balancedTrain.xs);
    const trainYs = tf.tensor2d(balancedTrain.ys, [balancedTrain.ys.length, 1]);
    const valXs = tf.tensor3d(dataset.valXs);
    const valYs = tf.tensor2d(dataset.valYs, [dataset.valYs.length, 1]);

    const fmtMetric = (n: number | undefined): string =>
      typeof n === "number" && Number.isFinite(n) ? n.toFixed(4) : "n/a";

    let bestObjective: LossObjectiveScores | null = null;
    /** Holder so post-`fit()` reads see composite scores (closure assignments to locals are not typed through `await`). */
    const bestCompositeObjectiveRef: { current: LossObjectiveScores | null } = {
      current: null,
    };
    let bestCompositeEpoch = 0;
    let bestCompositeWeights: tfTypes.Tensor[] | null = null;

    let bestPromotionHoldoutEpoch = 0;
    let bestPromotionHoldoutWeights: tfTypes.Tensor[] | null = null;
    const bestPromotionHoldoutRef: {
      current: PromotionHoldoutScores | null;
    } = { current: null };

    let bestValLoss = Number.POSITIVE_INFINITY;
    let bestValLossEpoch = 0;
    let bestValLossWeights: tfTypes.Tensor[] | null = null;

    const disposePredictOutput = (
      predRaw: tfTypes.Tensor | tfTypes.Tensor[],
    ) => {
      if (Array.isArray(predRaw)) tf.dispose(predRaw);
      else predRaw.dispose();
    };

    const callbacks: tfTypes.CustomCallbackArgs[] = [
      {
        onEpochEnd: async (epoch, logs) => {
          const valLossRaw = logs?.val_loss;
          const valLossNum =
            typeof valLossRaw === "number" && Number.isFinite(valLossRaw)
              ? valLossRaw
              : Number.POSITIVE_INFINITY;

          if (valLossNum < bestValLoss) {
            if (bestValLossWeights) tf.dispose(bestValLossWeights);
            bestValLossWeights = model.getWeights().map((w) => w.clone());
            bestValLoss = valLossNum;
            bestValLossEpoch = epoch + 1;
          }

          const valLen = dataset.valYs.length;
          const epochNum = epoch + 1;
          const every = aiCfg.objectiveCheckpointEveryNEpochs;
          const runObjective =
            valLen >= 2 &&
            (every <= 1 || epochNum === aiCfg.epochs || epochNum % every === 0);
          if (runObjective) {
            const predRaw = model.predict(valXs);
            const valPred = Array.isArray(predRaw)
              ? (predRaw[0] as tfTypes.Tensor)
              : (predRaw as tfTypes.Tensor);
            const rawProbs = Array.from(valPred.dataSync());
            disposePredictOutput(predRaw);

            const pr = prAucLoss(rawProbs, dataset.valYs);
            const fpFnLossObjective = fpFnWeightedLoss({
              probs: rawProbs,
              labels: dataset.valYs,
              pnls: dataset.valPnls,
              threshold: aiCfg.confidenceThreshold,
              fpWeight: aiCfg.lossObjectiveFpWeight,
            });
            const cand: LossObjectiveScores = {
              valPrAucLoss: pr,
              valFnPnlWeightedLoss: fpFnLossObjective,
              valLoss: valLossNum,
            };
            if (
              !bestObjective ||
              isBetterLossObjectivePickBest(cand, bestObjective)
            ) {
              if (bestCompositeWeights) tf.dispose(bestCompositeWeights);
              bestCompositeWeights = model.getWeights().map((w) => w.clone());
              bestObjective = cand;
              bestCompositeObjectiveRef.current = cand;
              bestCompositeEpoch = epoch + 1;
              const logPayload: Record<string, string | number> = {
                epoch: bestCompositeEpoch,
                valPrAucLoss: fmtMetric(pr),
                valFnPnlWeightedLossObjective: fmtMetric(fpFnLossObjective),
                valLoss: fmtMetric(valLossNum),
                lossObjectiveFpWeight: aiCfg.lossObjectiveFpWeight,
              };
              if (aiCfg.lossObjectiveFpWeight !== 1) {
                logPayload.valFnPnlWeightedLossUnweighted = fmtMetric(
                  fpFnWeightedLoss({
                    probs: rawProbs,
                    labels: dataset.valYs,
                    pnls: dataset.valPnls,
                    threshold: aiCfg.confidenceThreshold,
                  }),
                );
              }
              console.log(
                `[gru-trainer] GRU best checkpoint (loss objective)\n${inspect(
                  logPayload,
                  {
                    colors: false,
                    compact: false,
                    depth: null,
                    breakLength: 100,
                  },
                )}`,
              );
            }

            if (aiCfg.promotionHoldoutCheckpointEnabled) {
              const holdoutConf = confusionAtThreshold(
                rawProbs,
                dataset.valYs,
                aiCfg.promotionHoldoutThreshold,
              );
              const holdoutCand: PromotionHoldoutScores = {
                tp: holdoutConf.tp,
                fp: holdoutConf.fp,
                valLoss: valLossNum,
              };
              if (
                !bestPromotionHoldoutRef.current ||
                isBetterPromotionHoldoutPick(
                  holdoutCand,
                  bestPromotionHoldoutRef.current,
                  aiCfg.promotionHoldoutMaxFp,
                )
              ) {
                if (bestPromotionHoldoutWeights) {
                  tf.dispose(bestPromotionHoldoutWeights);
                }
                bestPromotionHoldoutWeights = model
                  .getWeights()
                  .map((w) => w.clone());
                bestPromotionHoldoutRef.current = holdoutCand;
                bestPromotionHoldoutEpoch = epoch + 1;
                console.log(
                  `[gru-trainer] GRU best checkpoint (promotion holdout @ ${aiCfg.promotionHoldoutThreshold})\n${inspect(
                    {
                      epoch: bestPromotionHoldoutEpoch,
                      tp: holdoutCand.tp,
                      fp: holdoutCand.fp,
                      maxFp: aiCfg.promotionHoldoutMaxFp,
                      valLoss: fmtMetric(valLossNum),
                    },
                    {
                      colors: false,
                      compact: false,
                      depth: null,
                      breakLength: 100,
                    },
                  )}`,
                );
              }
            }
          }

          console.log(
            `[gru-trainer] GRU epoch complete\n${inspect(
              {
                epoch: epoch + 1,
                epochs: aiCfg.epochs,
                loss: fmtMetric(logs?.loss),
                accuracy: fmtMetric(logs?.acc ?? logs?.accuracy),
                valLoss: fmtMetric(logs?.val_loss),
                valAccuracy: fmtMetric(logs?.val_acc ?? logs?.val_accuracy),
              },
              {
                colors: false,
                compact: false,
                depth: null,
                breakLength: 100,
              },
            )}`,
          );
        },
      },
    ];
    // NOTE: tfjs (JS backend) callback binding for earlyStopping is unstable here,
    // so we log every epoch and rely on configured epoch count for now.

    const trainRiskYs = aiCfg.twoHeadEnabled
      ? (tf.sub(tf.scalar(1), trainYs) as tfTypes.Tensor)
      : null;
    const valRiskYs = aiCfg.twoHeadEnabled
      ? (tf.sub(tf.scalar(1), valYs) as tfTypes.Tensor)
      : null;
    const trainTargets = aiCfg.twoHeadEnabled
      ? [trainYs, trainRiskYs!]
      : trainYs;
    const valTargets = aiCfg.twoHeadEnabled ? [valYs, valRiskYs!] : valYs;
    const fitClassWeight = aiCfg.twoHeadEnabled ? undefined : classWeight;
    const history = await model.fit(trainXs, trainTargets as never, {
      epochs: aiCfg.epochs,
      batchSize: aiCfg.batchSize,
      validationData: [valXs, valTargets as never],
      verbose: 1,
      callbacks,
      classWeight: fitClassWeight,
    });

    if (
      bestPromotionHoldoutWeights &&
      bestPromotionHoldoutEpoch > 0 &&
      aiCfg.promotionHoldoutCheckpointEnabled
    ) {
      if (bestCompositeWeights) {
        tf.dispose(bestCompositeWeights);
        bestCompositeWeights = null;
      }
      if (bestValLossWeights) {
        tf.dispose(bestValLossWeights);
        bestValLossWeights = null;
      }
      model.setWeights(bestPromotionHoldoutWeights);
      tf.dispose(bestPromotionHoldoutWeights);
      bestPromotionHoldoutWeights = null;
      log.info("Restored best model weights (promotion holdout)", {
        bestEpoch: bestPromotionHoldoutEpoch,
        tp: bestPromotionHoldoutRef.current?.tp ?? "n/a",
        fp: bestPromotionHoldoutRef.current?.fp ?? "n/a",
        threshold: aiCfg.promotionHoldoutThreshold,
        maxFp: aiCfg.promotionHoldoutMaxFp,
      });
    } else if (bestCompositeWeights && bestCompositeEpoch > 0) {
      if (bestPromotionHoldoutWeights) {
        tf.dispose(bestPromotionHoldoutWeights);
        bestPromotionHoldoutWeights = null;
      }
      if (bestValLossWeights) {
        tf.dispose(bestValLossWeights);
        bestValLossWeights = null;
      }
      model.setWeights(bestCompositeWeights);
      tf.dispose(bestCompositeWeights);
      bestCompositeWeights = null;
      log.info("Restored best model weights (loss objective)", {
        bestEpoch: bestCompositeEpoch,
        valPrAucLoss: bestCompositeObjectiveRef.current
          ? fmtMetric(bestCompositeObjectiveRef.current.valPrAucLoss)
          : "n/a",
        valFnPnlWeightedLossObjective: bestCompositeObjectiveRef.current
          ? fmtMetric(bestCompositeObjectiveRef.current.valFnPnlWeightedLoss)
          : "n/a",
        lossObjectiveFpWeight: aiCfg.lossObjectiveFpWeight,
      });
    } else if (bestValLossWeights && bestValLossEpoch > 0) {
      if (bestCompositeWeights) {
        tf.dispose(bestCompositeWeights);
        bestCompositeWeights = null;
      }
      model.setWeights(bestValLossWeights);
      tf.dispose(bestValLossWeights);
      bestValLossWeights = null;
      log.info("Restored best model weights (val_loss fallback)", {
        bestEpoch: bestValLossEpoch,
        bestValLoss: fmtMetric(bestValLoss),
      });
    }

    const predRawFinal = model.predict(valXs);
    const valPredFinal = Array.isArray(predRawFinal)
      ? (predRawFinal[0] as import("@tensorflow/tfjs").Tensor)
      : (predRawFinal as import("@tensorflow/tfjs").Tensor);
    const rawProbsFull = Array.from(await valPredFinal.data());

    const nVal = dataset.valYs.length;
    const useCalibHoldout = nVal >= 8;
    const calibN = useCalibHoldout ? Math.floor(nVal / 2) : nVal;
    const rawCalib = rawProbsFull.slice(0, calibN);
    const labelsCalib = dataset.valYs.slice(0, calibN);
    const rawMetrics = useCalibHoldout
      ? rawProbsFull.slice(calibN)
      : rawProbsFull.slice(0);
    const labelsMetrics = useCalibHoldout
      ? dataset.valYs.slice(calibN)
      : dataset.valYs.slice(0);
    const pnlsMetrics = useCalibHoldout
      ? dataset.valPnls.slice(calibN)
      : dataset.valPnls.slice(0);

    const calibrationTemperature = aiCfg.calibrationEnabled
      ? calibrateTemperatureScaling({
          probs: rawCalib,
          labels: labelsCalib,
        })
      : 1;
    const probsMetrics = rawMetrics.map((p) =>
      applyTemperatureToProb(p, calibrationTemperature),
    );

    const inBoundsIdx: number[] = [];
    for (let i = 0; i < probsMetrics.length; i++) {
      const p = probsMetrics[i]!;
      if (p >= aiCfg.confidenceLowerBound && p <= aiCfg.confidenceUpperBound) {
        inBoundsIdx.push(i);
      }
    }
    const probsIn = inBoundsIdx.map((i) => probsMetrics[i]!);
    const labelsIn = inBoundsIdx.map((i) => labelsMetrics[i]!);
    const pnlsIn = inBoundsIdx.map((i) => pnlsMetrics[i]!);

    const sweepThresholds = confidenceThresholdSweepGrid(
      aiCfg.confidenceLowerBound,
    );
    const sweepRows =
      probsIn.length > 0
        ? thresholdSweepFromArrays(probsIn, labelsIn, pnlsIn, sweepThresholds)
        : [];
    const bestSweep = bestThresholdByTrustPnl(sweepRows);

    const reliabilityRows = reliabilityByConfidenceBuckets(
      probsMetrics,
      labelsMetrics,
    );

    const metrics = evaluateBinaryMetrics(
      probsMetrics,
      labelsMetrics,
      aiCfg.confidenceThreshold,
    );
    const liveConfusion = confusionAtThreshold(
      probsMetrics,
      labelsMetrics,
      aiCfg.confidenceThreshold,
    );
    const valSpecificity = specificity(liveConfusion);
    const valPrAucLoss = prAucLoss(probsMetrics, labelsMetrics);
    const valFpFnWeightedLoss = fpFnWeightedLoss({
      probs: probsMetrics,
      labels: labelsMetrics,
      pnls: pnlsMetrics,
      threshold: aiCfg.confidenceThreshold,
    });
    const valTpTnAmount = tpTnAmount({
      probs: probsMetrics,
      labels: labelsMetrics,
      pnls: pnlsMetrics,
      threshold: aiCfg.confidenceThreshold,
    });
    const valTrustPnl = pnlsMetrics.reduce(
      (sum, pnl, i) =>
        probsMetrics[i]! >= aiCfg.confidenceThreshold ? sum + pnl : sum,
      0,
    );
    const valMetricsHoldoutBrier = brierScoreFromArrays(
      probsMetrics,
      labelsMetrics,
    );
    log.info("GRU loss-focused objective metrics (metrics holdout)", {
      threshold: aiCfg.confidenceThreshold,
      calibHoldout: useCalibHoldout,
      valPrAucLoss: fmtMetric(valPrAucLoss),
      valSpecificity: fmtMetric(valSpecificity),
      valFpFnWeightedLoss: fmtMetric(valFpFnWeightedLoss),
      valTpTnAmount: fmtMetric(valTpTnAmount),
      valTrustPnl: fmtMetric(valTrustPnl),
      calibrationTemperature: fmtMetric(calibrationTemperature),
      recommendedThreshold: bestSweep?.threshold,
      recommendedTrustPnl: bestSweep?.trustPnl,
    });
    const runId = uuidv4();
    const modelVersion = `${new Date().toISOString().slice(0, 10)}-${runId.slice(0, 8)}`;
    const trainedAt = new Date().toISOString();
    let modelStoragePrefix = "not-persisted";
    let tmpDir: string | null = null;
    if (persistModelToStorage) {
      tmpDir = path.join(os.tmpdir(), `gru-model-${runId}`);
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
        calibrationTemperature:
          aiCfg.calibrationEnabled && Number.isFinite(calibrationTemperature)
            ? calibrationTemperature
            : undefined,
        valReliabilityBucketsJson: JSON.stringify(reliabilityRows),
        valThresholdSweepJson: JSON.stringify(sweepRows),
        recommendedValThreshold: bestSweep?.threshold,
        recommendedValTrustPnl: bestSweep?.trustPnl,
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

    const checkpointSelectionEpoch =
      bestCompositeEpoch > 0
        ? bestCompositeEpoch
        : bestValLossEpoch > 0
          ? bestValLossEpoch
          : undefined;

    const run: AiModelRunSummary = {
      runId,
      modelVersion,
      modelStoragePrefix,
      source: options.source,
      trainedAt,
      ...(seedInt !== null ? { trainingSeed: seedInt } : {}),
      tensorflowBackend: backend,
      trainingDataSources: buildGruTrainingDataSourcesSnapshot({
        trainingSyntheticJsonl: aiCfg.trainingSyntheticJsonl,
        load: trainingLoad,
      }),
      sequenceLength: dataset.sequenceLength,
      features: [...dataset.featureNames],
      trainSamples: dataset.trainXs.length,
      valSamples: dataset.valXs.length,
      settledTradesUsed: dataset.settledTradesUsed,
      deadzoneExcludedCount: dataset.deadzoneExcludedCount,
      blockLabelWinToLossCount: dataset.blockLabelWinToLossCount,
      inBandSequenceExcludedCount: dataset.inBandSequenceExcludedCount,
      tradesWithStoredAiScore: dataset.tradesWithStoredAiScore,
      classBalanceWinRate: dataset.classBalanceWinRate,
      valLoss:
        bestCompositeObjectiveRef.current?.valLoss ??
        (bestValLossEpoch > 0
          ? bestValLoss
          : lastValue(history.history["val_loss"])),
      valAccuracy: metrics.accuracy,
      valAuc: metrics.auc,
      valPrecision: metrics.precision,
      valRecall: metrics.recall,
      valSpecificity,
      valBalancedAccuracy: metrics.balancedAccuracy,
      valPrAucLoss,
      valBrier: metrics.brier,
      valFpFnWeightedLoss,
      /** Backward-compatible alias. */
      valFnPnlWeightedLoss: valFpFnWeightedLoss,
      /** Backward-compatible alias. */
      valFnPnlWeightedCost: valFpFnWeightedLoss,
      valTpTnAmount,
      /** Backward-compatible alias. */
      valTpPnlAmount: valTpTnAmount,
      valTrustPnl,
      calibrationTemperature,
      ...(checkpointSelectionEpoch !== undefined
        ? { checkpointSelectionEpoch }
        : {}),
      valMetricsHoldoutBrier,
      ...(bestSweep?.threshold !== undefined
        ? { recommendedValThreshold: bestSweep.threshold }
        : {}),
      ...(bestSweep?.trustPnl !== undefined
        ? { recommendedValTrustPnl: bestSweep.trustPnl }
        : {}),
      valThresholdSweepJson: JSON.stringify(sweepRows),
      valReliabilityBucketsJson: JSON.stringify(reliabilityRows),
      valInBoundsSweepSamples: probsIn.length,
    };

    if (persistModelToStorage) {
      await addAiModelRun(run);
      await saveAiModelStatus({
        enabled: true,
        latest: run,
        lastError: null,
      });
    }

    const disposal: tfTypes.Tensor[] = [trainXs, trainYs, valXs, valYs];
    if (Array.isArray(predRawFinal)) disposal.push(...predRawFinal);
    else disposal.push(predRawFinal);
    if (aiCfg.twoHeadEnabled) {
      if (trainRiskYs) disposal.push(trainRiskYs);
      if (valRiskYs) disposal.push(valRiskYs);
    }
    tf.dispose(disposal);
    model.dispose();
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
    if (seeded) {
      Math.random = prevMathRandom;
    }
    return { status: "trained", run };
  } catch (error) {
    if (seeded) {
      Math.random = prevMathRandom;
    }
    const reason = error instanceof Error ? error.message : String(error);
    await saveAiModelStatus({
      enabled: aiCfg.enabled,
      latest: (await loadAiModelStatus())?.latest ?? null,
      lastError: reason,
    });
    log.error("GRU training failed", { error: reason });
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

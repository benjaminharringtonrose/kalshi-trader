import type { TradeRecord } from "../../types";
import type { LoadedInferenceModel } from "../models/inference";
import {
  buildTradeFeatureVector,
  ensureDefaultDisableFeatureGroupsEnv,
  normalizeFeatureVector,
  evaluateBinaryMetrics,
  type AiFeatureNormalization,
  type BinaryEvalMetrics,
} from "../training/features";
import { applyTemperatureToProb } from "./loss-metrics";

/** Deciles, moments, and 10 equal-width bins on [0, 1] for calibration diagnostics. */
export interface ProbDistributionSummary {
  count: number;
  min: number;
  max: number;
  mean: number;
  std: number;
  /** p0, p10, …, p100 (11 values). Empty when `count === 0`. */
  deciles: number[];
  histogram10: { binStart: number; binEnd: number; count: number }[];
}

export interface GruProbDiagnostics {
  rawSigmoid: ProbDistributionSummary;
  calibrated: ProbDistributionSummary;
  /** Stats on logit(p_raw) with p clamped to (1e-6, 1-1e-6). Low std ⇒ collapsed pre-temperature logits. */
  rawLogit: {
    count: number;
    mean: number;
    std: number;
    min: number;
    max: number;
  };
  /** mean(calibrated) - mean(raw). */
  meanShiftCalibration: number;
  /** Fraction of rows with raw sigmoid >= threshold. */
  fractionRawGteThreshold: number;
  /** Fraction of rows with calibrated p >= threshold. */
  fractionCalibratedGteThreshold: number;
  /** Share of rows where (raw >= threshold) equals (calibrated >= threshold). */
  fractionPredAgreementRawVsCalibrated: number;
  meanRawActualWins: number;
  meanRawActualLosses: number;
}

function percentileLinear(sorted: number[], p: number): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  if (n === 1) return sorted[0]!;
  const rank = (p / 100) * (n - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (rank - lo);
}

function histogram01(
  values: number[],
  numBins: number,
): { binStart: number; binEnd: number; count: number }[] {
  const bins = Array.from({ length: numBins }, (_, i) => ({
    binStart: i / numBins,
    binEnd: (i + 1) / numBins,
    count: 0,
  }));
  for (const v of values) {
    const x = Math.max(0, Math.min(1, v));
    let idx = Math.floor(x * numBins);
    if (idx >= numBins) idx = numBins - 1;
    bins[idx]!.count++;
  }
  return bins;
}

export function summarizeProbSample(values: number[]): ProbDistributionSummary {
  if (values.length === 0) {
    return {
      count: 0,
      min: Number.NaN,
      max: Number.NaN,
      mean: Number.NaN,
      std: Number.NaN,
      deciles: [],
      histogram10: [],
    };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const n = values.length;
  const min = sorted[0]!;
  const max = sorted[n - 1]!;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const variance = values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / n;
  const deciles: number[] = [];
  for (let p = 0; p <= 100; p += 10) {
    deciles.push(percentileLinear(sorted, p));
  }
  return {
    count: n,
    min,
    max,
    mean,
    std: Math.sqrt(variance),
    deciles,
    histogram10: histogram01(values, 10),
  };
}

function summarizeRawLogit(values: number[]): GruProbDiagnostics["rawLogit"] {
  const logits = values.map((p) => {
    const x = Math.max(1e-6, Math.min(1 - 1e-6, p));
    return Math.log(x / (1 - x));
  });
  const n = logits.length;
  if (n === 0) {
    return { count: 0, mean: Number.NaN, std: Number.NaN, min: Number.NaN, max: Number.NaN };
  }
  const mean = logits.reduce((s, v) => s + v, 0) / n;
  const variance = logits.reduce((s, v) => s + (v - mean) * (v - mean), 0) / n;
  return {
    count: n,
    mean,
    std: Math.sqrt(variance),
    min: Math.min(...logits),
    max: Math.max(...logits),
  };
}

function buildProbDiagnostics(args: {
  probsRaw: number[];
  probsCalibrated: number[];
  labels: number[];
  threshold: number;
}): GruProbDiagnostics {
  const { probsRaw, probsCalibrated, labels, threshold } = args;
  const rawSigmoid = summarizeProbSample(probsRaw);
  const calibrated = summarizeProbSample(probsCalibrated);
  const rawLogit = summarizeRawLogit(probsRaw);
  const meanShiftCalibration =
    probsCalibrated.length > 0
      ? probsCalibrated.reduce((s, v) => s + v, 0) / probsCalibrated.length -
        probsRaw.reduce((s, v) => s + v, 0) / probsRaw.length
      : 0;

  let nGteRaw = 0;
  let nGteCal = 0;
  let nAgree = 0;
  const n = probsRaw.length;
  for (let i = 0; i < n; i++) {
    const gr = probsRaw[i]! >= threshold;
    const gc = probsCalibrated[i]! >= threshold;
    if (gr) nGteRaw++;
    if (gc) nGteCal++;
    if (gr === gc) nAgree++;
  }

  const winIdx = labels.map((y, i) => (y === 1 ? i : -1)).filter((i) => i >= 0);
  const lossIdx = labels.map((y, i) => (y === 0 ? i : -1)).filter((i) => i >= 0);
  const meanRawActualWins =
    winIdx.length > 0
      ? winIdx.reduce((s, i) => s + probsRaw[i]!, 0) / winIdx.length
      : 0;
  const meanRawActualLosses =
    lossIdx.length > 0
      ? lossIdx.reduce((s, i) => s + probsRaw[i]!, 0) / lossIdx.length
      : 0;

  return {
    rawSigmoid,
    calibrated,
    rawLogit,
    meanShiftCalibration,
    fractionRawGteThreshold: n > 0 ? nGteRaw / n : 0,
    fractionCalibratedGteThreshold: n > 0 ? nGteCal / n : 0,
    fractionPredAgreementRawVsCalibrated: n > 0 ? nAgree / n : 0,
    meanRawActualWins,
    meanRawActualLosses,
  };
}

export interface TrainingParityBacktestRow {
  tradeId: string;
  ticker: string;
  createdAt: string;
  actualWin: number;
  pnl: number;
  /** Normalized sequence aligned to `featureCount`; shape [sequenceLength, featureCount]. */
  seqNormalized: number[][];
}

function alignFeatureRow(row: number[], featureCount: number): number[] {
  if (row.length === featureCount) return row;
  if (row.length > featureCount) return row.slice(0, featureCount);
  return [...row, ...new Array(featureCount - row.length).fill(0)];
}

function normalizeSequenceRows(
  rawSeq: number[][],
  normalization: AiFeatureNormalization,
  featureCount: number,
): number[][] {
  return rawSeq.map((row) =>
    normalizeFeatureVector(alignFeatureRow(row, featureCount), normalization),
  );
}

/**
 * Builds sequences the same way as `buildSequenceDataset`: each step is
 * `buildTradeFeatureVector(trade)` for trades in chronological order (after deadzone filter).
 * Uses the **saved** model normalization (not re-derived), matching deployed inference scaling.
 */
export function buildTrainingParityBacktestRows(args: {
  trades: TradeRecord[];
  sequenceLength: number;
  labelDeadzonePnl: number;
  normalization: AiFeatureNormalization;
  featureCount: number;
  /** If set, only include sequences whose chronological index ≥ this (0 = first possible sequence). */
  minSequenceIndex?: number;
  /** If set, only include sequences whose chronological index ≤ this. */
  maxSequenceIndex?: number;
}): TrainingParityBacktestRow[] {
  const {
    trades,
    sequenceLength,
    labelDeadzonePnl,
    normalization,
    featureCount,
    minSequenceIndex = 0,
    maxSequenceIndex = Number.POSITIVE_INFINITY,
  } = args;
  const deadzone = Math.max(0, labelDeadzonePnl);
  const settled = trades
    .filter((t) => t.status === "settled" && t.pnl !== null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const rows = settled
    .filter((trade) => Math.abs(trade.pnl ?? 0) >= deadzone)
    .map((trade) => ({
      trade,
      x: buildTradeFeatureVector(trade),
      y: (trade.pnl ?? 0) > 0 ? 1 : 0,
      pnl: trade.pnl ?? 0,
    }));

  const out: TrainingParityBacktestRow[] = [];
  for (let i = sequenceLength - 1; i < rows.length; i++) {
    const seqIndex = i - (sequenceLength - 1);
    if (seqIndex < minSequenceIndex || seqIndex > maxSequenceIndex) continue;
    const rawSeq: number[][] = [];
    for (let j = i - sequenceLength + 1; j <= i; j++) {
      rawSeq.push(rows[j]!.x);
    }
    const t = rows[i]!.trade;
    out.push({
      tradeId: t.id,
      ticker: t.ticker,
      createdAt: t.createdAt,
      actualWin: rows[i]!.y,
      pnl: rows[i]!.pnl,
      seqNormalized: normalizeSequenceRows(rawSeq, normalization, featureCount),
    });
  }
  return out;
}

/** Same time-ordered validation split as `buildSequenceDataset` on the sequence axis. */
export function validationSplitMinSequenceIndex(args: {
  settledAfterDeadzoneCount: number;
  sequenceLength: number;
  validationSplit: number;
}): number {
  const { sequenceLength, validationSplit } = args;
  const rowCount = args.settledAfterDeadzoneCount;
  if (rowCount < sequenceLength) return 0;
  const nSeq = rowCount - sequenceLength + 1;
  const splitIdx = Math.max(
    1,
    Math.min(nSeq - 1, Math.floor(nSeq * (1 - validationSplit))),
  );
  return splitIdx;
}

export function countRowsAfterDeadzone(
  trades: TradeRecord[],
  labelDeadzonePnl: number,
): number {
  const deadzone = Math.max(0, labelDeadzonePnl);
  const settled = trades.filter(
    (t) => t.status === "settled" && t.pnl !== null,
  );
  return settled.filter((t) => Math.abs(t.pnl ?? 0) >= deadzone).length;
}

export interface GruBacktestResult {
  modelVersion: string;
  sequenceLength: number;
  threshold: number;
  calibrationTemperature: number;
  evaluatedSequences: number;
  metrics: BinaryEvalMetrics;
  /** Share of rows where predicted win matches actual. */
  accuracy: number;
  confusion: { tp: number; fp: number; tn: number; fn: number };
  meanProbActualWins: number;
  meanProbActualLosses: number;
  /** Sum of `pnl` over evaluated rows (actual settlement P&L in the backtest slice). */
  totalSettlementPnl: number;
  /** Sum of `pnl` on rows where pred win @ threshold (take-all-pred-wins P&L). */
  trustPnlPredWin: number;
  /** Histogram / deciles for raw sigmoid vs temperature-scaled p; null if no rows. */
  probDiagnostics: GruProbDiagnostics | null;
}

/** Calibrated probabilities and labels for threshold sweeps (one forward pass). */
export async function collectGruBacktestCalibratedProbs(args: {
  loaded: LoadedInferenceModel;
  rows: TrainingParityBacktestRow[];
  batchSize?: number;
}): Promise<{
  probs: number[];
  probsRaw: number[];
  labels: number[];
  pnls: number[];
}> {
  const {
    loaded,
    rows,
    batchSize = Math.max(8, Math.min(128, rows.length || 8)),
  } = args;
  const { tf, model, calibrationTemperature } = loaded;
  const seqLen = loaded.sequenceLength;
  const feats = loaded.featureCount;
  const probs: number[] = [];
  const probsRaw: number[] = [];
  const labels = rows.map((r) => r.actualWin);
  const pnls = rows.map((r) => r.pnl);

  if (rows.length === 0) {
    return { probs, probsRaw, labels, pnls };
  }

  for (let start = 0; start < rows.length; start += batchSize) {
    const chunk = rows.slice(start, start + batchSize);
    const batchTensor = tf.tensor3d(
      chunk.map((r) => r.seqNormalized),
      [chunk.length, seqLen, feats],
    );
    const predRaw = model.predict(batchTensor);
    const winTensor = Array.isArray(predRaw)
      ? (predRaw[0] as import("@tensorflow/tfjs").Tensor)
      : (predRaw as import("@tensorflow/tfjs").Tensor);
    const data = await winTensor.data();
    for (let k = 0; k < chunk.length; k++) {
      const pRaw = Math.max(0, Math.min(1, data[k] ?? 0.5));
      probsRaw.push(pRaw);
      probs.push(applyTemperatureToProb(pRaw, calibrationTemperature));
    }
    if (Array.isArray(predRaw)) {
      tf.dispose([batchTensor, ...predRaw]);
    } else {
      tf.dispose([batchTensor, winTensor]);
    }
  }

  return { probs, probsRaw, labels, pnls };
}

/** Inclusive grid from min through max in step increments (e.g. 0.50–0.90 by 0.05). */
export function backtestThresholdSweepGrid(
  min = 0.5,
  max = 0.9,
  step = 0.05,
): number[] {
  const thresholds: number[] = [];
  for (let t = min; t <= max + 1e-9; t += step) {
    thresholds.push(Number(t.toFixed(2)));
  }
  return thresholds;
}

/**
 * Run forward pass on normalized sequences with the loaded model; apply temperature and threshold.
 */
export async function runGruBacktestOnSequences(args: {
  loaded: LoadedInferenceModel;
  rows: TrainingParityBacktestRow[];
  confidenceThreshold: number;
  batchSize?: number;
}): Promise<GruBacktestResult> {
  const {
    loaded,
    rows,
    confidenceThreshold,
    batchSize = Math.max(8, Math.min(128, rows.length || 8)),
  } = args;
  const { calibrationTemperature } = loaded;

  const { probs, probsRaw, labels, pnls } =
    await collectGruBacktestCalibratedProbs({ loaded, rows, batchSize });
  const totalSettlementPnl = pnls.reduce((s, p) => s + p, 0);
  let trustPnlPredWin = 0;
  for (let i = 0; i < probs.length; i++) {
    if (probs[i]! >= confidenceThreshold) trustPnlPredWin += pnls[i]!;
  }

  if (rows.length === 0) {
    const metrics = evaluateBinaryMetrics([], [], confidenceThreshold);
    return {
      modelVersion: loaded.modelVersion,
      sequenceLength: loaded.sequenceLength,
      threshold: confidenceThreshold,
      calibrationTemperature,
      evaluatedSequences: 0,
      metrics,
      accuracy: 0,
      confusion: { tp: 0, fp: 0, tn: 0, fn: 0 },
      meanProbActualWins: 0,
      meanProbActualLosses: 0,
      totalSettlementPnl: 0,
      trustPnlPredWin: 0,
      probDiagnostics: null,
    };
  }

  const metrics = evaluateBinaryMetrics(probs, labels, confidenceThreshold);
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < probs.length; i++) {
    const pred = probs[i]! >= confidenceThreshold ? 1 : 0;
    const label = labels[i]!;
    if (pred === 1 && label === 1) tp++;
    else if (pred === 1 && label === 0) fp++;
    else if (pred === 0 && label === 0) tn++;
    else fn++;
  }
  const accuracy = probs.length > 0 ? (tp + tn) / probs.length : 0;

  const winIdx = labels.map((y, i) => (y === 1 ? i : -1)).filter((i) => i >= 0);
  const lossIdx = labels.map((y, i) => (y === 0 ? i : -1)).filter((i) => i >= 0);
  const meanProbActualWins =
    winIdx.length > 0
      ? winIdx.reduce((s, i) => s + probs[i]!, 0) / winIdx.length
      : 0;
  const meanProbActualLosses =
    lossIdx.length > 0
      ? lossIdx.reduce((s, i) => s + probs[i]!, 0) / lossIdx.length
      : 0;

  const probDiagnostics = buildProbDiagnostics({
    probsRaw,
    probsCalibrated: probs,
    labels,
    threshold: confidenceThreshold,
  });

  return {
    modelVersion: loaded.modelVersion,
    sequenceLength: loaded.sequenceLength,
    threshold: confidenceThreshold,
    calibrationTemperature,
    evaluatedSequences: rows.length,
    metrics,
    accuracy,
    confusion: { tp, fp, tn, fn },
    meanProbActualWins,
    meanProbActualLosses,
    totalSettlementPnl,
    trustPnlPredWin,
    probDiagnostics,
  };
}

/** Ensures feature toggles match training defaults before building vectors. */
export function ensureBacktestFeatureEnv(): void {
  ensureDefaultDisableFeatureGroupsEnv();
}

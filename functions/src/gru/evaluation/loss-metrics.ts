export interface BinaryConfusion {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export function confusionAtThreshold(
  probs: number[],
  labels: number[],
  threshold: number,
): BinaryConfusion {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < probs.length; i++) {
    const pred = probs[i]! >= threshold ? 1 : 0;
    const label = labels[i]!;
    if (pred === 1 && label === 1) tp++;
    else if (pred === 1 && label === 0) fp++;
    else if (pred === 0 && label === 0) tn++;
    else fn++;
  }
  return { tp, fp, tn, fn };
}

export function specificity(confusion: BinaryConfusion): number {
  const denom = confusion.tn + confusion.fp;
  return denom > 0 ? confusion.tn / denom : 0;
}

export function balancedAccuracy(confusion: BinaryConfusion): number {
  const recallDenom = confusion.tp + confusion.fn;
  const recall = recallDenom > 0 ? confusion.tp / recallDenom : 0;
  return (recall + specificity(confusion)) * 0.5;
}

export function brierScore(probs: number[], labels: number[]): number {
  if (probs.length === 0 || probs.length !== labels.length) return 0;
  let sum = 0;
  for (let i = 0; i < probs.length; i++) {
    const y = labels[i]!;
    const err = probs[i]! - y;
    sum += err * err;
  }
  return sum / probs.length;
}

export function prAucLoss(probs: number[], labels: number[]): number {
  if (probs.length === 0 || probs.length !== labels.length) return 0;
  const scored = probs
    .map((p, i) => ({ score: 1 - p, y: labels[i] === 0 ? 1 : 0 }))
    .sort((a, b) => b.score - a.score);
  const pos = scored.reduce((s, r) => s + r.y, 0);
  if (pos === 0) return 0;

  let tp = 0;
  let fp = 0;
  let prevRecall = 0;
  let prevPrecision = 1;
  let auc = 0;
  for (const row of scored) {
    if (row.y === 1) tp++;
    else fp++;
    const recall = tp / pos;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
    auc += (recall - prevRecall) * ((precision + prevPrecision) * 0.5);
    prevRecall = recall;
    prevPrecision = precision;
  }
  return auc;
}

export function fnPnlWeightedCost(args: {
  probs: number[];
  labels: number[];
  pnls: number[];
  threshold: number;
}): number {
  const { probs, labels, pnls, threshold } = args;
  if (probs.length === 0 || probs.length !== labels.length || probs.length !== pnls.length) {
    return 0;
  }
  let totalCost = 0;
  for (let i = 0; i < probs.length; i++) {
    const predWin = probs[i]! >= threshold;
    const isWin = labels[i] === 1;
    if (!predWin && isWin) {
      totalCost += Math.max(0, pnls[i]!);
    }
  }
  return totalCost;
}

export function tpPnlAmount(args: {
  probs: number[];
  labels: number[];
  pnls: number[];
  threshold: number;
}): number {
  const { probs, labels, pnls, threshold } = args;
  if (probs.length === 0 || probs.length !== labels.length || probs.length !== pnls.length) {
    return 0;
  }
  let total = 0;
  for (let i = 0; i < probs.length; i++) {
    const predWin = probs[i]! >= threshold;
    const isWin = labels[i] === 1;
    if (predWin && isWin) {
      total += Math.max(0, pnls[i]!);
    }
  }
  return total;
}

export function fpFnWeightedLoss(args: {
  probs: number[];
  labels: number[];
  pnls: number[];
  threshold: number;
  /**
   * Multiplier on false-positive PnL cost only (`max(0, -pnl)` when pred win, actual loss).
   * Default 1. Values above 1 in checkpoint selection prefer fewer costly FPs.
   */
  fpWeight?: number;
}): number {
  const { probs, labels, pnls, threshold, fpWeight: fpWeightRaw } = args;
  const fpWeight =
    typeof fpWeightRaw === "number" && Number.isFinite(fpWeightRaw) && fpWeightRaw > 0
      ? fpWeightRaw
      : 1;
  if (probs.length === 0 || probs.length !== labels.length || probs.length !== pnls.length) {
    return 0;
  }
  let totalLoss = 0;
  for (let i = 0; i < probs.length; i++) {
    const predWin = probs[i]! >= threshold;
    const isWin = labels[i] === 1;
    const pnl = pnls[i]!;
    if (!predWin && isWin) {
      totalLoss += Math.max(0, pnl);
    } else if (predWin && !isWin) {
      totalLoss += fpWeight * Math.max(0, -pnl);
    }
  }
  return totalLoss;
}

export function tpTnAmount(args: {
  probs: number[];
  labels: number[];
  pnls: number[];
  threshold: number;
}): number {
  const { probs, labels, pnls, threshold } = args;
  if (probs.length === 0 || probs.length !== labels.length || probs.length !== pnls.length) {
    return 0;
  }
  let total = 0;
  for (let i = 0; i < probs.length; i++) {
    const predWin = probs[i]! >= threshold;
    const isWin = labels[i] === 1;
    const pnl = pnls[i]!;
    if (predWin && isWin) {
      total += Math.max(0, pnl);
    } else if (!predWin && !isWin) {
      total += Math.max(0, -pnl);
    }
  }
  return total;
}

export function calibrateTemperatureScaling(args: {
  probs: number[];
  labels: number[];
  minTemp?: number;
  maxTemp?: number;
  step?: number;
}): number {
  const { probs, labels, minTemp = 0.5, maxTemp = 3, step = 0.05 } = args;
  if (probs.length === 0 || probs.length !== labels.length) return 1;
  let bestTemp = 1;
  let bestLoss = Number.POSITIVE_INFINITY;
  for (let t = minTemp; t <= maxTemp + 1e-9; t += step) {
    let total = 0;
    for (let i = 0; i < probs.length; i++) {
      const calibrated = applyTemperatureToProb(probs[i]!, t);
      const y = labels[i]!;
      total += -(
        y * Math.log(Math.max(1e-8, calibrated)) +
        (1 - y) * Math.log(Math.max(1e-8, 1 - calibrated))
      );
    }
    const avg = total / probs.length;
    if (avg < bestLoss) {
      bestLoss = avg;
      bestTemp = t;
    }
  }
  return bestTemp;
}

export function applyTemperatureToProb(prob: number, temperature: number): number {
  const p = Math.max(1e-6, Math.min(1 - 1e-6, prob));
  const t = Math.max(1e-3, temperature);
  const logit = Math.log(p / (1 - p));
  const z = logit / t;
  return 1 / (1 + Math.exp(-z));
}

/** Same ordering as `pickBestRun` in `scripts/train-gru.ts` (higher PR-AUC on loss class wins). */
export interface LossObjectiveScores {
  valPrAucLoss: number;
  valFpFnWeightedLoss: number;
  valLoss: number;
}

export function isBetterLossObjectivePickBest(
  candidate: LossObjectiveScores,
  best: LossObjectiveScores,
): boolean {
  if (candidate.valPrAucLoss > best.valPrAucLoss) return true;
  if (candidate.valPrAucLoss < best.valPrAucLoss) return false;
  if (candidate.valFpFnWeightedLoss < best.valFpFnWeightedLoss) return true;
  if (candidate.valFpFnWeightedLoss > best.valFpFnWeightedLoss) return false;
  return candidate.valLoss < best.valLoss;
}

/** Read FP/FN weighted loss from a metrics blob (supports pre-rename archive keys). */
export function readArchivedValFpFnWeightedLoss(
  record: Record<string, unknown>,
): number | undefined {
  const v =
    record["valFpFnWeightedLoss"] ??
    record["valFnPnlWeightedLoss"] ??
    record["valFnPnlWeightedCost"];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** Read TP/TN amount from a metrics blob (supports pre-rename archive keys). */
export function readArchivedValTpTnAmount(
  record: Record<string, unknown>,
): number | undefined {
  const v = record["valTpTnAmount"] ?? record["valTpPnlAmount"];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

export interface PromotionHoldoutScores {
  tp: number;
  fp: number;
  valLoss: number;
}

/** Prefer FP within cap, then higher TP, then TP/FP ratio. */
export function isBetterPromotionHoldoutPick(
  candidate: PromotionHoldoutScores,
  best: PromotionHoldoutScores,
  maxFp: number,
): boolean {
  const candOk = candidate.fp <= maxFp;
  const bestOk = best.fp <= maxFp;
  if (candOk && !bestOk) return true;
  if (!candOk && bestOk) return false;
  if (candOk && bestOk) {
    if (candidate.tp > best.tp) return true;
    if (candidate.tp < best.tp) return false;
    const candRatio =
      candidate.fp > 0 ? candidate.tp / candidate.fp : candidate.tp;
    const bestRatio = best.fp > 0 ? best.tp / best.fp : best.tp;
    if (candRatio > bestRatio) return true;
    if (candRatio < bestRatio) return false;
  }
  if (candidate.fp < best.fp) return true;
  if (candidate.fp > best.fp) return false;
  return candidate.tp > best.tp;
}

export interface ThresholdSweepRowVal {
  threshold: number;
  samples: number;
  accepted: number;
  trustPnl: number;
}

/**
 * Fixed 0.05-spaced thresholds from 0.50 through 0.95.
 */
export function confidenceThresholdSweepGrid(): number[] {
  const thresholds: number[] = [];
  for (let t = 0.5; t <= 0.95 + 1e-9; t += 0.05) {
    thresholds.push(Number(t.toFixed(2)));
  }
  return thresholds;
}

/** Threshold sweep on parallel arrays (settled val rows). */
export function thresholdSweepFromArrays(
  probs: number[],
  labels: number[],
  pnls: number[],
  thresholds: number[],
): ThresholdSweepRowVal[] {
  const n = probs.length;
  return thresholds.map((threshold) => {
    let tp = 0;
    let fp = 0;
    let tn = 0;
    let fn = 0;
    let trustPnl = 0;
    for (let i = 0; i < n; i++) {
      const predWin = probs[i]! >= threshold;
      const win = labels[i]! > 0;
      if (predWin) trustPnl += pnls[i]!;
      if (predWin && win) tp++;
      else if (predWin && !win) fp++;
      else if (!predWin && win) fn++;
      else tn++;
    }
    return {
      threshold,
      samples: n,
      accepted: tp + fp,
      trustPnl: Math.round(trustPnl * 100) / 100,
    };
  });
}

export function bestThresholdByTrustPnl(
  rows: ThresholdSweepRowVal[],
): { threshold: number; trustPnl: number } | null {
  if (rows.length === 0) return null;
  let best = rows[0]!;
  for (const r of rows) {
    if (r.trustPnl > best.trustPnl) best = r;
  }
  return { threshold: best.threshold, trustPnl: best.trustPnl };
}

export interface ReliabilityBucketRow {
  bucket: string;
  count: number;
  meanPred: number;
  winRate: number;
}

/** Same confidence bins as dashboard AI analytics bucket table. */
export function reliabilityByConfidenceBuckets(
  probs: number[],
  labels: number[],
): ReliabilityBucketRow[] {
  const defs = [
    { min: 0.5, max: 0.6, label: "0.50-0.59" },
    { min: 0.6, max: 0.7, label: "0.60-0.69" },
    { min: 0.7, max: 0.8, label: "0.70-0.79" },
    { min: 0.8, max: 0.9, label: "0.80-0.89" },
    { min: 0.9, max: 1.01, label: "0.90-1.00" },
  ];
  const rows: ReliabilityBucketRow[] = [];
  for (const b of defs) {
    const idx: number[] = [];
    for (let i = 0; i < probs.length; i++) {
      const p = probs[i]!;
      if (p >= b.min && p < b.max) idx.push(i);
    }
    if (idx.length === 0) continue;
    let sumP = 0;
    let wins = 0;
    for (const i of idx) {
      sumP += probs[i]!;
      if (labels[i]! > 0) wins++;
    }
    rows.push({
      bucket: b.label,
      count: idx.length,
      meanPred: Math.round((sumP / idx.length) * 1000) / 1000,
      winRate: Math.round((wins / idx.length) * 1000) / 1000,
    });
  }
  return rows;
}

export function brierScoreFromArrays(probs: number[], labels: number[]): number {
  if (probs.length === 0 || probs.length !== labels.length) return 0;
  let sum = 0;
  for (let i = 0; i < probs.length; i++) {
    const y = labels[i]! > 0 ? 1 : 0;
    const e = probs[i]! - y;
    sum += e * e;
  }
  return sum / probs.length;
}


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


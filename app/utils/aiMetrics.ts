import type { TradeRecord } from "./types";
import { aiPredWinAtThreshold } from "./aiPrediction";

export interface AiScoredTrade {
  prob: number;
  actualWin: boolean;
  pnl: number;
  /** Entry-time label when stored on the trade doc. */
  predLabel?: "win" | "loss";
}

export interface ConfusionStats {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  total: number;
  precision: number;
  recall: number;
  specificity: number;
  balancedAccuracy: number;
}

export interface ConfusionPnlStats {
  tpPnl: number;
  fpPnl: number;
  tnPnl: number;
  fnPnl: number;
  tpAvgPnl: number;
  fpAvgPnl: number;
  tnAvgPnl: number;
  fnAvgPnl: number;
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

export function toAiScoredTrades(rows: TradeRecord[]): AiScoredTrade[] {
  return rows
    .filter(
      (t) => t.status === "settled" && t.pnl != null && t.aiPredWinProb != null,
    )
    .map((t) => ({
      prob: Math.max(0, Math.min(1, t.aiPredWinProb ?? 0)),
      actualWin: (t.pnl ?? 0) > 0,
      pnl: t.pnl ?? 0,
      predLabel: t.aiPredLabel,
    }));
}

function predictedWin(
  row: AiScoredTrade,
  threshold: number,
  options?: { probOnly?: boolean },
): boolean {
  if (options?.probOnly) return row.prob >= threshold;
  return aiPredWinAtThreshold(
    { aiPredWinProb: row.prob, aiPredLabel: row.predLabel },
    threshold,
  );
}

export function brierScore(rows: AiScoredTrade[]): number {
  if (rows.length === 0) return 0;
  let sum = 0;
  for (const r of rows) {
    const y = r.actualWin ? 1 : 0;
    const err = r.prob - y;
    sum += err * err;
  }
  return sum / rows.length;
}

export function prAucLoss(rows: AiScoredTrade[]): number {
  if (rows.length === 0) return 0;
  const scored = rows
    .map((r) => ({ score: 1 - r.prob, y: r.actualWin ? 0 : 1 }))
    .sort((a, b) => b.score - a.score);
  const pos = scored.reduce((s, r) => s + r.y, 0);
  if (pos === 0) return 0;

  let tp = 0;
  let fp = 0;
  let prevRecall = 0;
  let prevPrecision = 1;
  let auc = 0;

  for (const r of scored) {
    if (r.y === 1) tp++;
    else fp++;
    const recall = tp / pos;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
    auc += (recall - prevRecall) * ((precision + prevPrecision) * 0.5);
    prevRecall = recall;
    prevPrecision = precision;
  }
  return auc;
}

export function computeConfusion(
  rows: AiScoredTrade[],
  threshold: number,
  options?: { probOnly?: boolean },
): ConfusionStats {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const r of rows) {
    const predWin = predictedWin(r, threshold, options);
    if (predWin && r.actualWin) tp++;
    else if (predWin && !r.actualWin) fp++;
    else if (!predWin && r.actualWin) fn++;
    else tn++;
  }
  const total = tp + fp + tn + fn;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const specificity = tn + fp > 0 ? tn / (tn + fp) : 0;
  return {
    tp,
    fp,
    tn,
    fn,
    total,
    precision,
    recall,
    specificity,
    balancedAccuracy: (recall + specificity) * 0.5,
  };
}

export function computeConfusionPnl(
  rows: AiScoredTrade[],
  threshold: number,
  options?: { probOnly?: boolean },
): ConfusionPnlStats {
  let tpPnl = 0;
  let fpPnl = 0;
  let tnPnl = 0;
  let fnPnl = 0;
  let tpN = 0;
  let fpN = 0;
  let tnN = 0;
  let fnN = 0;
  for (const r of rows) {
    const predWin = predictedWin(r, threshold, options);
    if (predWin && r.actualWin) {
      tpPnl += r.pnl;
      tpN++;
    } else if (predWin && !r.actualWin) {
      fpPnl += r.pnl;
      fpN++;
    } else if (!predWin && r.actualWin) {
      fnPnl += r.pnl;
      fnN++;
    } else {
      tnPnl += r.pnl;
      tnN++;
    }
  }
  return {
    tpPnl,
    fpPnl,
    tnPnl,
    fnPnl,
    tpAvgPnl: tpN > 0 ? tpPnl / tpN : 0,
    fpAvgPnl: fpN > 0 ? fpPnl / fpN : 0,
    tnAvgPnl: tnN > 0 ? tnPnl / tnN : 0,
    fnAvgPnl: fnN > 0 ? fnPnl / fnN : 0,
  };
}

/** Sum of TP win P&L plus TN avoided-loss P&L (matches training `tpTnAmount`). */
export function computeTpTnAmount(
  rows: AiScoredTrade[],
  threshold: number,
  options?: { probOnly?: boolean },
): number {
  let total = 0;
  for (const r of rows) {
    const predWin = predictedWin(r, threshold, options);
    if (predWin && r.actualWin) {
      total += Math.max(0, r.pnl);
    } else if (!predWin && !r.actualWin) {
      total += Math.max(0, -r.pnl);
    }
  }
  return total;
}

/** Pred-win trust P&L: realized P&L only when model would take (p >= threshold). */
export function computeInBoundsTrustPnl(
  rows: AiScoredTrade[],
  threshold: number,
): number {
  let total = 0;
  for (const r of rows) {
    if (predictedWin(r, threshold)) total += r.pnl;
  }
  return total;
}

export interface ThresholdSweepRow {
  threshold: number;
  samples: number;
  accepted: number;
  precision: number;
  recall: number;
  specificity: number;
  balancedAccuracy: number;
  trustPnl: number;
}

export function thresholdSweep(
  rows: AiScoredTrade[],
  thresholds: number[],
): ThresholdSweepRow[] {
  return thresholds.map((threshold) => {
    const c = computeConfusion(rows, threshold, { probOnly: true });
    let trustPnl = 0;
    for (const r of rows) {
      if (r.prob >= threshold) trustPnl += r.pnl;
    }
    return {
      threshold,
      samples: c.total,
      accepted: c.tp + c.fp,
      precision: c.precision,
      recall: c.recall,
      specificity: c.specificity,
      balancedAccuracy: c.balancedAccuracy,
      trustPnl,
    };
  });
}

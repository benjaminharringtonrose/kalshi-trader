import type { TradeRecord } from "./types";

export interface AiLossBucketRow {
  label: string;
  count: number;
  totalPnl: number;
  avgAiProb: number;
  falsePositiveCount: number;
}

export interface AiLossAssetRow {
  asset: string;
  lossCount: number;
  totalPnl: number;
  falsePositiveCount: number;
  avgAiProbOnLosses: number;
}

export interface AiLossAnalysisSummary {
  totalLossCount: number;
  totalLossPnl: number;
  withAiPredCount: number;
  withAiPredPnl: number;
  inBoundsLossCount: number;
  inBoundsLossPnl: number;
  falsePositiveCount: number;
  falsePositivePnl: number;
  falseNegativeCount: number;
  falseNegativePnl: number;
  skippedWinCount: number;
  skippedWinPnl: number;
  outOfBoundsLossCount: number;
  outOfBoundsLossPnl: number;
  avgAiProbOnLosses: number;
  avgAiProbOnFalsePositives: number;
}

export interface AiLossAnalysisResult {
  summary: AiLossAnalysisSummary;
  probBuckets: AiLossBucketRow[];
  byAsset: AiLossAssetRow[];
  falsePositives: TradeRecord[];
  recentLosses: TradeRecord[];
}

function isSettledLoss(t: TradeRecord): boolean {
  return t.status === "settled" && t.pnl != null && t.pnl < 0;
}

function hasAiPred(t: TradeRecord): boolean {
  return t.aiPredWinProb != null && Number.isFinite(t.aiPredWinProb);
}

function inBounds(p: number, lower: number, upper: number): boolean {
  return p >= lower && p <= upper;
}

function predWinAtThreshold(p: number, threshold: number): boolean {
  return p >= threshold;
}

/** Kalshi ticker → short asset label (matches loss diagnostics table). */
export function assetLabelFromTicker(ticker: string): string {
  const head = ticker.split("-")[0] ?? ticker;
  const m = head.match(/^(KX)?(BTC|ETH|SOL|XRP|DOGE|BNB|HYPE)/i);
  if (m?.[2]) return m[2].toUpperCase();
  return head.length > 10 ? `${head.slice(0, 9)}…` : head;
}

export function analyzeAiLosses(args: {
  trades: TradeRecord[];
  lowerBound: number;
  upperBound: number;
  threshold: number;
  recentLossLimit?: number;
  falsePositiveLimit?: number;
}): AiLossAnalysisResult {
  const {
    trades,
    lowerBound,
    upperBound,
    threshold,
    recentLossLimit = 15,
    falsePositiveLimit = 20,
  } = args;

  const allLosses = trades.filter(isSettledLoss);
  const lossesWithAi = allLosses.filter(hasAiPred);

  let falsePositives: TradeRecord[] = [];
  let falseNegatives: TradeRecord[] = [];
  let inBoundsLosses: TradeRecord[] = [];
  let outOfBoundsLosses: TradeRecord[] = [];

  for (const t of lossesWithAi) {
    const p = Math.max(0, Math.min(1, t.aiPredWinProb ?? 0));
    if (!inBounds(p, lowerBound, upperBound)) {
      outOfBoundsLosses.push(t);
      continue;
    }
    inBoundsLosses.push(t);
    if (predWinAtThreshold(p, threshold)) {
      falsePositives.push(t);
    }
  }

  const settledWithAi = trades.filter(
    (t) =>
      t.status === "settled" &&
      t.pnl != null &&
      hasAiPred(t) &&
      inBounds(
        Math.max(0, Math.min(1, t.aiPredWinProb ?? 0)),
        lowerBound,
        upperBound,
      ),
  );
  for (const t of settledWithAi) {
    const p = Math.max(0, Math.min(1, t.aiPredWinProb ?? 0));
    if (!predWinAtThreshold(p, threshold) && (t.pnl ?? 0) > 0) {
      falseNegatives.push(t);
    }
  }

  falsePositives.sort((a, b) => (a.pnl ?? 0) - (b.pnl ?? 0));
  const recentLosses = [...allLosses].sort((a, b) => {
    const tb =
      Date.parse(b.settledAt ?? "") || Date.parse(b.createdAt ?? "") || 0;
    const ta =
      Date.parse(a.settledAt ?? "") || Date.parse(a.createdAt ?? "") || 0;
    return tb - ta;
  });

  const sumPnl = (rows: TradeRecord[]) =>
    rows.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const avgProb = (rows: TradeRecord[]) => {
    if (rows.length === 0) return 0;
    return (
      rows.reduce((s, t) => s + (t.aiPredWinProb ?? 0), 0) / rows.length
    );
  };

  const probBucketDefs = [
    { min: 0, max: 0.6, label: "<0.60" },
    { min: 0.6, max: 0.68, label: "0.60–0.67" },
    { min: 0.68, max: 0.75, label: "0.68–0.74" },
    { min: 0.75, max: 0.82, label: "0.75–0.81" },
    { min: 0.82, max: 0.9, label: "0.82–0.89" },
    { min: 0.9, max: 1.01, label: "0.90+" },
  ];

  const probBuckets: AiLossBucketRow[] = probBucketDefs
    .map((b) => {
      const rows = lossesWithAi.filter((t) => {
        const p = t.aiPredWinProb ?? 0;
        return p >= b.min && p < b.max;
      });
      const fps = rows.filter((t) => {
        const p = t.aiPredWinProb ?? 0;
        return (
          inBounds(p, lowerBound, upperBound) &&
          predWinAtThreshold(p, threshold)
        );
      });
      return {
        label: b.label,
        count: rows.length,
        totalPnl: sumPnl(rows),
        avgAiProb: avgProb(rows),
        falsePositiveCount: fps.length,
      };
    })
    .filter((r) => r.count > 0);

  const assetMap = new Map<string, TradeRecord[]>();
  for (const t of lossesWithAi) {
    const asset = assetLabelFromTicker(t.ticker);
    const list = assetMap.get(asset) ?? [];
    list.push(t);
    assetMap.set(asset, list);
  }

  const byAsset: AiLossAssetRow[] = [...assetMap.entries()]
    .map(([asset, rows]) => {
      const fps = rows.filter((t) => {
        const p = t.aiPredWinProb ?? 0;
        return (
          inBounds(p, lowerBound, upperBound) &&
          predWinAtThreshold(p, threshold)
        );
      });
      return {
        asset,
        lossCount: rows.length,
        totalPnl: sumPnl(rows),
        falsePositiveCount: fps.length,
        avgAiProbOnLosses: avgProb(rows),
      };
    })
    .sort((a, b) => a.totalPnl - b.totalPnl);

  const summary: AiLossAnalysisSummary = {
    totalLossCount: allLosses.length,
    totalLossPnl: sumPnl(allLosses),
    withAiPredCount: lossesWithAi.length,
    withAiPredPnl: sumPnl(lossesWithAi),
    inBoundsLossCount: inBoundsLosses.length,
    inBoundsLossPnl: sumPnl(inBoundsLosses),
    falsePositiveCount: falsePositives.length,
    falsePositivePnl: sumPnl(falsePositives),
    falseNegativeCount: falseNegatives.length,
    falseNegativePnl: sumPnl(falseNegatives),
    skippedWinCount: falseNegatives.length,
    skippedWinPnl: sumPnl(falseNegatives),
    outOfBoundsLossCount: outOfBoundsLosses.length,
    outOfBoundsLossPnl: sumPnl(outOfBoundsLosses),
    avgAiProbOnLosses: avgProb(lossesWithAi),
    avgAiProbOnFalsePositives: avgProb(falsePositives),
  };

  return {
    summary,
    probBuckets,
    byAsset,
    falsePositives: falsePositives.slice(0, falsePositiveLimit),
    recentLosses: recentLosses.slice(0, recentLossLimit),
  };
}

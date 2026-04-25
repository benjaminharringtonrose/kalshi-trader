/** Minimal trade shape for CLI print analysis (aligned with app / functions TradeRecord). */
export interface TradeRecord {
  id: string;
  ticker: string;
  title: string;
  strategy?: string;
  entryReason?: string;
  yesOrderId: string;
  noOrderId: string;
  yesPrice: number;
  noPrice: number;
  yesContracts: number;
  noContracts: number;
  totalCost: number;
  totalFees: number;
  edgePct: number;
  status: "open" | "settled" | "failed" | "partial" | "pending";
  pnl: number | null;
  settledAt: string | null;
  marketCloseAt: string | null;
  createdAt: string;
  aiPredWinProb?: number;
  aiPredConfidence?: number;
  aiPredLabel?: "win" | "loss";
  aiModelVersion?: string;
  aiPredAt?: string;
  combinedSpreadAtEntry?: number;
  directionalSpreadAtEntry?: number;
  entryTrendDisplacement?: number;
  entryTrendVolatility?: number;
  entrySpotVsStrikePct?: number;
  sizingStrength?: number;
  entryTrendUpStrength?: number;
  entryTrendDownStrength?: number;
}

export type Settled = TradeRecord & { pnl: number };

export interface BucketRow {
  bucket: string;
  count: number;
  wins: number;
  winRate: number;
  totalPnl: number;
  avgPnl: number;
  avgEdgePct: number;
}

export interface RankedEntryHourRow extends BucketRow {
  rank: number;
  pctOfSettled: number;
}

export interface TradeHighlight {
  id: string;
  ticker: string;
  pnl: number;
  edgePct: number;
  totalFees: number;
  effectiveEntryPrice: number | null;
}

export interface CliPrintModel {
  generatedAt: string;
  projectId: string;
  outputPath: string;
  summary: {
    totalDocuments: number;
    byStatus: Record<string, number>;
  };
  settled: null | {
    count: number;
    wins: number;
    losses: number;
    flat: number;
    winRate: number;
    totalPnl: number;
    avgPnl: number;
    totalFees: number;
    totalCost: number;
    /** Counterfactual: sum((max held-side contracts * $1) - totalCost) across settled trades. */
    totalMaxWinPnl: number;
    feeToCostRatio: number;
    avgEdgePct: number;
    avgWin: number;
    avgLoss: number;
    avgEdgeWinners: number | null;
    avgEdgeLosers: number | null;
    worst5: TradeHighlight[];
    best5: TradeHighlight[];
  };
  buckets: {
    byReportedEdgePct: BucketRow[];
    byEffectiveEntryPrice: BucketRow[];
    byTimeToCloseAtEntry: BucketRow[];
    byEntryHourEt: BucketRow[];
    byEntryHourOfDayEt: BucketRow[];
    byEntryDayOfWeekEt: BucketRow[];
    byEntryDateEt: BucketRow[];
  };
  entryHourOfDayEtRankings: null | {
    byTradeCount: RankedEntryHourRow[];
    byTotalPnlDesc: RankedEntryHourRow[];
  };
  entryDayOfWeekEtRankings: null | {
    mostTradesFirst: RankedEntryHourRow[];
    leastTradesFirst: RankedEntryHourRow[];
  };
  edgeHighLowNote: string | null;
  byAssetPrefix: Array<{
    prefix: string;
    count: number;
    winRate: number;
    totalPnl: number;
  }>;
  byAssetPrefixLast14Days: Array<{
    prefix: string;
    count: number;
    winRate: number;
    totalPnl: number;
  }>;
  assetPrefixLast14DaysMeta: {
    entryCreatedAtGte: string;
    asOf: string;
    settledTradesInWindow: number;
  };
}

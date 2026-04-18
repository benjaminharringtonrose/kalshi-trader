/**
 * Fetch trades + activityLogs from Firestore, print a summary, and write analysis JSON.
 * Includes loss diagnostics: held side, top-up vs initial, exit vs settle path, losing exits + peak ROI.
 *
 * Auth: GOOGLE_APPLICATION_CREDENTIALS, or functions/service-account.json, or ADC.
 * Output: functions/reports/trade-analysis.json (override with TRADE_ANALYSIS_OUT)
 * Optional: ACTIVITY_LOGS_MAX (default 20000) — cap activityLogs query size.
 *
 * Run: cd functions && npm run analyze:trades
 *
 * Console + JSON include ranked **entry hour-of-day ET** (`entryHourOfDayEtRankings`) and
 * **entry day-of-week ET** (`entryDayOfWeekEtRankings`: most vs least trades).
 *
 * Includes `positionSizingRetro`: counterfactual contract counts for `edge` vs `trend_spread`
 * using `tradeAnalysisSizingFromEnv()` (momentum env vars + `MAX_POSITION_SIZE` — **no `KALSHI_API_KEY`**
 * required) and entry activity `context` (`impliedYesAsk` / `impliedNoAsk`, optional `sizingStrength`,
 * `combinedSpreadAtEntry`).
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import { tradeAnalysisSizingFromEnv } from "../config";
import {
  combinedSpread,
  resolvePositionSize,
} from "../strategies/ev-directional";
import type { TradeRecord, ActivityLogEntry, ActivityLogKind } from "../types";
import { buildCliPrintModel } from "@kalshi/cli-trade-analysis";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

type Settled = TradeRecord & { pnl: number };

interface ExitPathSlice {
  count: number;
  wins: number;
  winRate: number;
  totalPnl: number;
  avgPnl: number;
}

interface BucketRow {
  bucket: string;
  count: number;
  wins: number;
  winRate: number;
  totalPnl: number;
  avgPnl: number;
  avgEdgePct: number;
}

/** `byEntryHourOfDayEt` row plus rank and % of settled trades (for ranked tables). */
interface RankedEntryHourRow extends BucketRow {
  rank: number;
  /** Share of settled trades in this hour, 0–100. */
  pctOfSettled: number;
}

interface TradeHighlight {
  id: string;
  ticker: string;
  pnl: number;
  edgePct: number;
  totalFees: number;
  effectiveEntryPrice: number | null;
}

interface TradeAnalysisReport {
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
    /** Monday–Sunday labels in America/New_York at trade `createdAt`. */
    byEntryDayOfWeekEt: BucketRow[];
    byEntryDateEt: BucketRow[];
  };
  /**
   * Same data as `buckets.byEntryHourOfDayEt`, sorted for quick scanning:
   * by trade count (desc), and by total P&L (desc). Omitted when no settled trades.
   */
  entryHourOfDayEtRankings: null | {
    byTradeCount: RankedEntryHourRow[];
    byTotalPnlDesc: RankedEntryHourRow[];
  };
  /**
   * Same data as `buckets.byEntryDayOfWeekEt`, sorted by trade count (most first, least first).
   */
  entryDayOfWeekEtRankings: null | {
    mostTradesFirst: RankedEntryHourRow[];
    leastTradesFirst: RankedEntryHourRow[];
  };
  edgeHighLowNote: string | null;
  edgeDeciles: null | Array<{
    decile: number;
    edgeMin: number;
    edgeMax: number;
    count: number;
    winRate: number;
    totalPnl: number;
  }>;
  /** Settled trades by Kalshi asset prefix; sorted by total P&L descending (best first). */
  byAssetPrefix: Array<{
    prefix: string;
    count: number;
    winRate: number;
    totalPnl: number;
  }>;
  /**
   * Same shape as `byAssetPrefix`, but only settled trades whose entry `createdAt` falls in the
   * last 14 days (relative to `assetPrefixLast14DaysMeta.asOf`). Best → worst total P&L.
   */
  byAssetPrefixLast14Days: Array<{
    prefix: string;
    count: number;
    winRate: number;
    totalPnl: number;
  }>;
  assetPrefixLast14DaysMeta: {
    /** Trades included have `createdAt` >= this (UTC ISO). */
    entryCreatedAtGte: string;
    /** When the rolling window was anchored (UTC ISO). */
    asOf: string;
    /** Settled trades in the window before grouping by prefix. */
    settledTradesInWindow: number;
  };
  byStrategy: Array<{
    strategy: string;
    totalTrades: number;
    settledCount: number;
    totalPnl: number;
  }>;
  byEntryReason: Array<{
    reason: string;
    count: number;
    winRate: number;
    totalPnl: number;
  }>;
  /** Directional leg held (arb = both). */
  byHeldSide: Array<{
    side: "yes" | "no" | "both";
    count: number;
    wins: number;
    winRate: number;
    totalPnl: number;
    avgPnl: number;
  }>;
  /** Parsed from entryReason (top-up vs first entry). */
  byTopUpEntry: Array<{
    flavor: "top_up" | "initial";
    count: number;
    wins: number;
    winRate: number;
    totalPnl: number;
    avgPnl: number;
  }>;
  /** Settled trades that have / lack an exit row with same tradeId. */
  settledExitPath: null | {
    withExitLog: ExitPathSlice;
    withoutExitLog: ExitPathSlice;
  };
  /** Losing exits only — where losses crystallize. */
  losingExitsByReason: Array<{
    exitTag: string;
    count: number;
    totalPnl: number;
    avgPnl: number;
    avgPeakRoi: number | null;
  }>;
  /** Compare peak ROI on winning vs losing exits (giveback signal). */
  exitPeakRoiWinnersVsLosers: null | {
    winningExits: number;
    losingExits: number;
    avgPeakWinners: number | null;
    avgPeakLosers: number | null;
  };
  /**
   * Counterfactual position sizes: `edge` vs `trend_spread` modes using **current**
   * `config` (env / defaults) and entry `activityLogs` context. Not historical engine state.
   */
  positionSizingRetro: null | {
    note: string;
    configUsed: {
      positionSizingMode: string;
      minEdgePct: number;
      maxSpread: number;
      positionSizingTrendWeight: number;
      positionSizingSpreadRef: number;
      minPositionSize: number;
      maxPositionSize: number;
    };
    matchedForCompare: number;
    skipped: {
      noEntryRow: number;
      notDirectionalStrategy: number;
      missingImpliedBook: number;
    };
    strengthSource: {
      fromSignalContext: number;
      fromParsedReason: number;
      imputedNeutral: number;
    };
    aggregates: {
      avgContractsActual: number | null;
      avgSizeEdgeMode: number | null;
      avgSizeTrendSpreadMode: number | null;
      avgAbsDeltaEdgeMinusTrend: number | null;
      countTrendLarger: number;
      countEdgeLarger: number;
      countEqual: number;
    };
    /** Exploratory: realized P&L when counterfactual trend size &gt; edge size vs not. */
    exploratoryPnLWhenTrendSizeGtEdge: null | {
      count: number;
      totalPnl: number;
      avgPnl: number;
    };
    exploratoryPnLWhenTrendSizeLteEdge: null | {
      count: number;
      totalPnl: number;
      avgPnl: number;
    };
  };
  open: {
    count: number;
    totalCost: number;
    totalFees: number;
  };
  failedCount: number;
  /** Joined view: activity exit/settlement vs same tradeId when present */
  activityTradeCorrelations: {
    settledTradeIds: number;
    withEntryLog: number;
    withExitLog: number;
    withSettlementLogByTicker: number;
  };
  activityLogs: ActivityLogsReport;
}

interface ExitReasonStatsRow {
  /** Normalized tag after `exit:` e.g. `take_profit`, `reversal` */
  exitTag: string;
  count: number;
  totalPnl: number;
  avgPnl: number;
  avgNetProfitPct: number | null;
  avgPeakRoi: number | null;
}

interface ActivityLogsReport {
  totalDocuments: number;
  queryNote: string | null;
  byKind: Record<string, number>;
  paperCount: number;
  liveCount: number;
  exitsByReason: ExitReasonStatsRow[];
  entriesByStrategy: Array<{
    strategy: string;
    count: number;
    avgEdgePct: number;
  }>;
  arb: {
    entries: number;
    failed: number;
    failRate: number | null;
  };
  hedges: { count: number; totalCost: number; avgCost: number };
  settlements: {
    count: number;
    totalPnl: number;
    resultYes: number;
    resultNo: number;
    avgPnl: number;
  };
  /** Heuristic flags for the JSON consumer */
  suggestedIssues: string[];
}

function defaultServiceAccountPath(): string {
  return path.resolve(__dirname, "..", "..", "service-account.json");
}

function defaultReportPath(): string {
  const override = process.env.TRADE_ANALYSIS_OUT?.trim();
  if (override)
    return path.isAbsolute(override)
      ? override
      : path.resolve(process.cwd(), override);
  return path.resolve(__dirname, "..", "..", "reports", "trade-analysis.json");
}

function initAdmin(): void {
  if (admin.apps.length > 0) return;

  const envProject =
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT;

  const keyFromEnv = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const keyLocal = defaultServiceAccountPath();
  const keyPath =
    keyFromEnv && fs.existsSync(keyFromEnv)
      ? keyFromEnv
      : fs.existsSync(keyLocal)
        ? keyLocal
        : null;

  if (keyPath) {
    const raw = JSON.parse(fs.readFileSync(keyPath, "utf8")) as {
      project_id?: string;
    };
    const projectId = envProject ?? raw.project_id ?? DEFAULT_PROJECT;
    admin.initializeApp({
      credential: admin.credential.cert(keyPath),
      projectId,
    });
    return;
  }

  admin.initializeApp({ projectId: envProject ?? DEFAULT_PROJECT });
}

function num(x: unknown, fallback = 0): number {
  const n = Number(x);
  return Number.isFinite(n) ? n : fallback;
}

function asTrade(id: string, data: admin.firestore.DocumentData): TradeRecord {
  return {
    id,
    ticker: String(data.ticker ?? ""),
    title: String(data.title ?? ""),
    strategy: data.strategy,
    entryReason: data.entryReason,
    yesOrderId: String(data.yesOrderId ?? ""),
    noOrderId: String(data.noOrderId ?? ""),
    yesPrice: num(data.yesPrice),
    noPrice: num(data.noPrice),
    yesContracts: num(data.yesContracts),
    noContracts: num(data.noContracts),
    totalCost: num(data.totalCost),
    totalFees: num(data.totalFees),
    edgePct: num(data.edgePct),
    status: (data.status ?? "open") as TradeRecord["status"],
    pnl: data.pnl === null || data.pnl === undefined ? null : num(data.pnl),
    settledAt: data.settledAt ?? null,
    marketCloseAt: data.marketCloseAt ?? null,
    createdAt: String(data.createdAt ?? ""),
  };
}

function heldSide(t: TradeRecord): "yes" | "no" | "both" {
  const y = t.yesContracts > 0;
  const n = t.noContracts > 0;
  if (y && !n) return "yes";
  if (n && !y) return "no";
  return "both";
}

function isTopUpEntry(t: TradeRecord): boolean {
  const r = (t.entryReason ?? "").toLowerCase();
  return r.includes("top-up") || r.includes("top up");
}

function aggregateSettled(arr: Settled[]): ExitPathSlice {
  const n = arr.length;
  if (n === 0) return { count: 0, wins: 0, winRate: 0, totalPnl: 0, avgPnl: 0 };
  const wins = arr.filter((t) => t.pnl > 0).length;
  const totalPnl = arr.reduce((a, t) => a + t.pnl, 0);
  return {
    count: n,
    wins,
    winRate: wins / n,
    totalPnl,
    avgPnl: totalPnl / n,
  };
}

function buildSettledExitPath(
  settled: Settled[],
  logs: ActivityLogEntry[],
): TradeAnalysisReport["settledExitPath"] {
  if (settled.length === 0) return null;
  const exitIds = new Set(
    logs.filter((l) => l.kind === "exit" && l.tradeId).map((l) => l.tradeId!),
  );
  const withExit: Settled[] = [];
  const without: Settled[] = [];
  for (const t of settled) {
    if (exitIds.has(t.id)) withExit.push(t);
    else without.push(t);
  }
  return {
    withExitLog: aggregateSettled(withExit),
    withoutExitLog: aggregateSettled(without),
  };
}

function buildByHeldSide(
  settled: Settled[],
): TradeAnalysisReport["byHeldSide"] {
  const m = new Map<"yes" | "no" | "both", Settled[]>();
  for (const t of settled) {
    const s = heldSide(t);
    if (!m.has(s)) m.set(s, []);
    m.get(s)!.push(t);
  }
  return (["yes", "no", "both"] as const)
    .map((side) => {
      const arr = m.get(side) ?? [];
      const a = aggregateSettled(arr);
      return {
        side,
        count: a.count,
        wins: a.wins,
        winRate: a.winRate,
        totalPnl: a.totalPnl,
        avgPnl: a.avgPnl,
      };
    })
    .filter((r) => r.count > 0);
}

function buildByTopUpEntry(
  settled: Settled[],
): TradeAnalysisReport["byTopUpEntry"] {
  const top = settled.filter(isTopUpEntry);
  const init = settled.filter((t) => !isTopUpEntry(t));
  const out: TradeAnalysisReport["byTopUpEntry"] = [];
  const ta = aggregateSettled(top);
  if (ta.count > 0)
    out.push({
      flavor: "top_up",
      count: ta.count,
      wins: ta.wins,
      winRate: ta.winRate,
      totalPnl: ta.totalPnl,
      avgPnl: ta.avgPnl,
    });
  const ia = aggregateSettled(init);
  if (ia.count > 0)
    out.push({
      flavor: "initial",
      count: ia.count,
      wins: ia.wins,
      winRate: ia.winRate,
      totalPnl: ia.totalPnl,
      avgPnl: ia.avgPnl,
    });
  return out;
}

function buildLosingExitsByReason(
  logs: ActivityLogEntry[],
): TradeAnalysisReport["losingExitsByReason"] {
  const losing = logs.filter(
    (l) =>
      l.kind === "exit" && l.pnl !== null && l.pnl !== undefined && l.pnl < 0,
  );
  const m = new Map<string, ActivityLogEntry[]>();
  for (const e of losing) {
    const tag = exitTagFromReason(e.reason);
    if (!m.has(tag)) m.set(tag, []);
    m.get(tag)!.push(e);
  }
  return [...m.entries()]
    .map(([exitTag, arr]) => {
      const pnls = arr.map((e) => e.pnl!).filter(Number.isFinite);
      const totalPnl = pnls.reduce((a, b) => a + b, 0);
      const peaks = arr
        .map((e) => ctxNum(e.context, "peakRoi"))
        .filter((x): x is number => x !== null);
      return {
        exitTag,
        count: arr.length,
        totalPnl,
        avgPnl: pnls.length ? totalPnl / pnls.length : 0,
        avgPeakRoi: peaks.length
          ? peaks.reduce((a, b) => a + b, 0) / peaks.length
          : null,
      };
    })
    .sort((a, b) => a.totalPnl - b.totalPnl);
}

function buildExitPeakRoiWinnersVsLosers(
  logs: ActivityLogEntry[],
): TradeAnalysisReport["exitPeakRoiWinnersVsLosers"] {
  const exits = logs.filter(
    (l): l is ActivityLogEntry & { pnl: number } =>
      l.kind === "exit" &&
      l.pnl !== null &&
      l.pnl !== undefined &&
      Number.isFinite(l.pnl),
  );
  if (exits.length === 0) return null;
  const winPeaks = exits
    .filter((l) => l.pnl > 0)
    .map((l) => ctxNum(l.context, "peakRoi"))
    .filter((x): x is number => x !== null);
  const lossPeaks = exits
    .filter((l) => l.pnl < 0)
    .map((l) => ctxNum(l.context, "peakRoi"))
    .filter((x): x is number => x !== null);
  const winN = exits.filter((l) => l.pnl > 0).length;
  const lossN = exits.filter((l) => l.pnl < 0).length;
  return {
    winningExits: winN,
    losingExits: lossN,
    avgPeakWinners: winPeaks.length
      ? winPeaks.reduce((a, b) => a + b, 0) / winPeaks.length
      : null,
    avgPeakLosers: lossPeaks.length
      ? lossPeaks.reduce((a, b) => a + b, 0) / lossPeaks.length
      : null,
  };
}

function bucketBy<T extends string>(
  list: Settled[],
  keyFn: (t: Settled) => T,
): Map<T, Settled[]> {
  const m = new Map<T, Settled[]>();
  for (const t of list) {
    const k = keyFn(t);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(t);
  }
  return m;
}

function buildEdgeDeciles(list: Settled[]): TradeAnalysisReport["edgeDeciles"] {
  if (list.length < 10) return null;
  const sorted = [...list].sort((a, b) => a.edgePct - b.edgePct);
  const n = sorted.length;
  const out: NonNullable<TradeAnalysisReport["edgeDeciles"]> = [];
  for (let d = 0; d < 10; d++) {
    const start = Math.floor((d * n) / 10);
    const end = Math.floor(((d + 1) * n) / 10);
    const chunk = sorted.slice(start, end);
    if (chunk.length === 0) continue;
    const edges = chunk.map((t) => t.edgePct);
    const wins = chunk.filter((t) => t.pnl > 0).length;
    const pnl = chunk.reduce((a, t) => a + t.pnl, 0);
    out.push({
      decile: d + 1,
      edgeMin: Math.min(...edges),
      edgeMax: Math.max(...edges),
      count: chunk.length,
      winRate: wins / chunk.length,
      totalPnl: pnl,
    });
  }
  return out;
}

const ACTIVITY_KINDS: ActivityLogKind[] = [
  "entry",
  "exit",
  "hedge",
  "settlement",
  "arb_entry",
  "arb_failed",
];

function asActivityLogKind(x: unknown): ActivityLogKind {
  return typeof x === "string" && (ACTIVITY_KINDS as string[]).includes(x)
    ? (x as ActivityLogKind)
    : "entry";
}

function asActivityLog(
  id: string,
  data: admin.firestore.DocumentData,
): ActivityLogEntry {
  const ctxRaw = data.context;
  const context =
    ctxRaw && typeof ctxRaw === "object" && !Array.isArray(ctxRaw)
      ? (ctxRaw as Record<string, unknown>)
      : undefined;
  return {
    id,
    createdAt: String(data.createdAt ?? ""),
    paperTrade: Boolean(data.paperTrade),
    kind: asActivityLogKind(data.kind),
    ticker: String(data.ticker ?? ""),
    title: data.title !== undefined ? String(data.title) : undefined,
    tradeId: data.tradeId !== undefined ? String(data.tradeId) : undefined,
    strategy: data.strategy !== undefined ? String(data.strategy) : undefined,
    reason: String(data.reason ?? ""),
    side: data.side as ActivityLogEntry["side"],
    yesContracts:
      data.yesContracts !== undefined ? num(data.yesContracts) : undefined,
    noContracts:
      data.noContracts !== undefined ? num(data.noContracts) : undefined,
    yesPrice: data.yesPrice !== undefined ? num(data.yesPrice) : undefined,
    noPrice: data.noPrice !== undefined ? num(data.noPrice) : undefined,
    contracts: data.contracts !== undefined ? num(data.contracts) : undefined,
    price: data.price !== undefined ? num(data.price) : undefined,
    totalCost: data.totalCost !== undefined ? num(data.totalCost) : undefined,
    totalFees: data.totalFees !== undefined ? num(data.totalFees) : undefined,
    edgePct: data.edgePct !== undefined ? num(data.edgePct) : undefined,
    pnl: data.pnl === null || data.pnl === undefined ? null : num(data.pnl),
    marketCloseAt: data.marketCloseAt ?? null,
    context,
  };
}

function ctxNum(
  ctx: Record<string, unknown> | undefined,
  key: string,
): number | null {
  if (!ctx) return null;
  const v = ctx[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
}

/** Parses `trend up=0.62` / `trend dn=0.58` from directional `entryReason` (main path). */
function parseStrengthFromEntryReason(reason: string): number | null {
  const up = /trend\s+up=([0-9.]+)/i.exec(reason);
  if (up) {
    const v = parseFloat(up[1]);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
  }
  const dn = /trend\s+dn=([0-9.]+)/i.exec(reason);
  if (dn) {
    const v = parseFloat(dn[1]);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
  }
  return null;
}

function buildPositionSizingRetro(
  settled: Settled[],
  activityLogRows: ActivityLogEntry[],
): TradeAnalysisReport["positionSizingRetro"] {
  const note =
    "Uses momentum + MAX_POSITION_SIZE from env via `tradeAnalysisSizingFromEnv()` (no Kalshi API key). Not live Firestore overrides at trade time. Strength: `context.sizingStrength` (new logs), else regex on entry reason, else 0.5 neutral. ATR shrink omitted (no ATR in logs).";

  const { momentum: baseMc, maxPositionSize } = tradeAnalysisSizingFromEnv();

  const cfgSnap = {
    positionSizingMode: baseMc.positionSizingMode,
    minEdgePct: baseMc.minEdgePct,
    maxSpread: baseMc.maxSpread,
    positionSizingTrendWeight: baseMc.positionSizingTrendWeight,
    positionSizingSpreadRef: baseMc.positionSizingSpreadRef,
    minPositionSize: baseMc.minPositionSize,
    maxPositionSize,
  };

  const mcEdge = { ...baseMc, positionSizingMode: "edge" as const };
  const mcTrend = {
    ...baseMc,
    positionSizingMode: "trend_spread" as const,
  };

  const entryByTradeId = new Map<string, ActivityLogEntry>();
  for (const l of activityLogRows) {
    if (l.kind === "entry" && l.tradeId) entryByTradeId.set(l.tradeId, l);
  }

  const skipped = {
    noEntryRow: 0,
    notDirectionalStrategy: 0,
    missingImpliedBook: 0,
  };
  const strengthSource = {
    fromSignalContext: 0,
    fromParsedReason: 0,
    imputedNeutral: 0,
  };

  const contractsList: number[] = [];
  const sizeEdgeList: number[] = [];
  const sizeTrendList: number[] = [];
  const absDeltaList: number[] = [];

  let countTrendLarger = 0;
  let countEdgeLarger = 0;
  let countEqual = 0;

  const pnlTrendGt: number[] = [];
  const pnlTrendLte: number[] = [];

  for (const t of settled) {
    if (heldSide(t) === "both") {
      skipped.notDirectionalStrategy++;
      continue;
    }
    if (t.strategy && t.strategy !== "custom") {
      skipped.notDirectionalStrategy++;
      continue;
    }

    const entry = entryByTradeId.get(t.id);
    if (!entry?.context) {
      skipped.noEntryRow++;
      continue;
    }
    const ctx = entry.context;
    const iy = ctxNum(ctx, "impliedYesAsk");
    const ino = ctxNum(ctx, "impliedNoAsk");
    if (iy === null || ino === null) {
      skipped.missingImpliedBook++;
      continue;
    }

    const spreadStored = ctxNum(ctx, "combinedSpreadAtEntry");
    const spreadVal =
      spreadStored !== null ? spreadStored : combinedSpread(iy, ino);

    let strength = ctxNum(ctx, "sizingStrength");
    let src: "context" | "parsed" | "neutral" = "neutral";
    if (strength !== null) {
      src = "context";
    } else {
      const parsed = parseStrengthFromEntryReason(entry.reason);
      if (parsed !== null) {
        strength = parsed;
        src = "parsed";
      } else {
        strength = 0.5;
        src = "neutral";
      }
    }
    if (src === "context") strengthSource.fromSignalContext++;
    else if (src === "parsed") strengthSource.fromParsedReason++;
    else strengthSource.imputedNeutral++;

    const sizeE = resolvePositionSize(
      mcEdge,
      t.edgePct,
      strength,
      spreadVal,
      cfgSnap.minPositionSize,
      cfgSnap.maxPositionSize,
      undefined,
    );
    const sizeT = resolvePositionSize(
      mcTrend,
      t.edgePct,
      strength,
      spreadVal,
      cfgSnap.minPositionSize,
      cfgSnap.maxPositionSize,
      undefined,
    );

    const c =
      t.yesContracts > 0
        ? t.yesContracts
        : t.noContracts > 0
          ? t.noContracts
          : 0;
    contractsList.push(c);
    sizeEdgeList.push(sizeE);
    sizeTrendList.push(sizeT);
    absDeltaList.push(Math.abs(sizeE - sizeT));

    if (sizeT > sizeE) {
      countTrendLarger++;
      pnlTrendGt.push(t.pnl);
    } else if (sizeE > sizeT) {
      countEdgeLarger++;
      pnlTrendLte.push(t.pnl);
    } else {
      countEqual++;
      pnlTrendLte.push(t.pnl);
    }
  }

  const nMatch = sizeEdgeList.length;
  const avg = (arr: number[]) =>
    arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

  const exploratoryPnLWhenTrendSizeGtEdge =
    pnlTrendGt.length > 0
      ? {
          count: pnlTrendGt.length,
          totalPnl: pnlTrendGt.reduce((a, b) => a + b, 0),
          avgPnl: pnlTrendGt.reduce((a, b) => a + b, 0) / pnlTrendGt.length,
        }
      : null;

  const pnlLteCombined = [...pnlTrendLte];
  const exploratoryPnLWhenTrendSizeLteEdge =
    pnlLteCombined.length > 0
      ? {
          count: pnlLteCombined.length,
          totalPnl: pnlLteCombined.reduce((a, b) => a + b, 0),
          avgPnl:
            pnlLteCombined.reduce((a, b) => a + b, 0) / pnlLteCombined.length,
        }
      : null;

  return {
    note,
    configUsed: cfgSnap,
    matchedForCompare: nMatch,
    skipped,
    strengthSource,
    aggregates: {
      avgContractsActual: avg(contractsList),
      avgSizeEdgeMode: avg(sizeEdgeList),
      avgSizeTrendSpreadMode: avg(sizeTrendList),
      avgAbsDeltaEdgeMinusTrend: avg(absDeltaList),
      countTrendLarger,
      countEdgeLarger,
      countEqual,
    },
    exploratoryPnLWhenTrendSizeGtEdge,
    exploratoryPnLWhenTrendSizeLteEdge,
  };
}

function exitTagFromReason(reason: string): string {
  if (reason.startsWith("exit:")) return reason.slice(5);
  return reason || "unknown";
}

function buildActivityLogsReport(
  logs: ActivityLogEntry[],
  queryNote: string | null,
): ActivityLogsReport {
  const byKind: Record<string, number> = {};
  let paperCount = 0;
  let liveCount = 0;
  for (const l of logs) {
    byKind[l.kind] = (byKind[l.kind] ?? 0) + 1;
    if (l.paperTrade) paperCount++;
    else liveCount++;
  }

  const exits = logs.filter((l) => l.kind === "exit");
  const exitGroups = new Map<string, ActivityLogEntry[]>();
  for (const e of exits) {
    const tag = exitTagFromReason(e.reason);
    if (!exitGroups.has(tag)) exitGroups.set(tag, []);
    exitGroups.get(tag)!.push(e);
  }
  const exitsByReason: ExitReasonStatsRow[] = [...exitGroups.entries()]
    .map(([exitTag, arr]) => {
      const pnls = arr
        .map((e) => e.pnl)
        .filter(
          (p): p is number =>
            p !== null && p !== undefined && Number.isFinite(p),
        );
      const npcts = arr
        .map((e) => ctxNum(e.context, "netProfitPct"))
        .filter((x): x is number => x !== null);
      const peaks = arr
        .map((e) => ctxNum(e.context, "peakRoi"))
        .filter((x): x is number => x !== null);
      const totalPnl = pnls.reduce((a, b) => a + b, 0);
      return {
        exitTag,
        count: arr.length,
        totalPnl,
        avgPnl: pnls.length ? totalPnl / pnls.length : 0,
        avgNetProfitPct: npcts.length
          ? npcts.reduce((a, b) => a + b, 0) / npcts.length
          : null,
        avgPeakRoi: peaks.length
          ? peaks.reduce((a, b) => a + b, 0) / peaks.length
          : null,
      };
    })
    .sort((a, b) => a.totalPnl - b.totalPnl);

  const directionalEntries = logs.filter((l) => l.kind === "entry");
  const stratMap = new Map<string, ActivityLogEntry[]>();
  for (const e of directionalEntries) {
    const s = e.strategy ?? "(none)";
    if (!stratMap.has(s)) stratMap.set(s, []);
    stratMap.get(s)!.push(e);
  }
  const entriesByStrategy = [...stratMap.entries()]
    .map(([strategy, arr]) => {
      const edges = arr
        .map((e) => e.edgePct)
        .filter(
          (x): x is number => typeof x === "number" && Number.isFinite(x),
        );
      return {
        strategy,
        count: arr.length,
        avgEdgePct: edges.length
          ? edges.reduce((sum, x) => sum + x, 0) / edges.length
          : 0,
      };
    })
    .sort((a, b) => b.count - a.count);

  const arbEntries = logs.filter((l) => l.kind === "arb_entry").length;
  const arbFailed = logs.filter((l) => l.kind === "arb_failed").length;
  const arbTotal = arbEntries + arbFailed;

  const hedges = logs.filter((l) => l.kind === "hedge");
  const hedgeCosts = hedges
    .map((h) => h.totalCost)
    .filter((x): x is number => x !== undefined && Number.isFinite(x));
  const hedgeTotalCost = hedgeCosts.reduce((a, b) => a + b, 0);

  const settles = logs.filter((l) => l.kind === "settlement");
  const setPnls = settles
    .map((s) => s.pnl)
    .filter(
      (p): p is number => p !== null && p !== undefined && Number.isFinite(p),
    );
  let resultYes = 0;
  let resultNo = 0;
  for (const s of settles) {
    const r = s.context?.["result"];
    if (r === "yes") resultYes++;
    else if (r === "no") resultNo++;
  }
  const settlementTotalPnl = setPnls.reduce((a, b) => a + b, 0);

  const suggestedIssues: string[] = [];

  if (logs.length === 0) {
    suggestedIssues.push(
      "activityLogs is empty — no exit/hedge/settlement telemetry yet (or collection was cleared by reset_paper).",
    );
  } else {
    if (arbFailed >= 3 && arbTotal > 0 && arbFailed / arbTotal >= 0.2) {
      suggestedIssues.push(
        `Arb: ${arbFailed}/${arbTotal} activity rows are arb_failed (${((100 * arbFailed) / arbTotal).toFixed(0)}%) — check FOK liquidity, dual-leg fills, and spread.`,
      );
    }
    const rev = exitsByReason.find((r) => r.exitTag === "reversal");
    const tp = exitsByReason.find((r) => r.exitTag === "take_profit");
    if (
      rev &&
      tp &&
      rev.count >= 2 &&
      tp.count >= 2 &&
      rev.avgPnl < tp.avgPnl &&
      rev.avgPnl < 0
    ) {
      suggestedIssues.push(
        `Reversal exits (${rev.count}) avg P&L $${rev.avgPnl.toFixed(2)} vs take-profit (${tp.count}) avg $${tp.avgPnl.toFixed(2)} — trend reversals may be costly; review EXIT_REVERSAL_* gates.`,
      );
    }
    const sl = exitsByReason.find((r) => r.exitTag === "stop_loss");
    if (sl && sl.count >= 4 && sl.avgPnl < -5) {
      suggestedIssues.push(
        `Stop-loss exits: ${sl.count} events, avg P&L $${sl.avgPnl.toFixed(2)} — many hard stops; revisit EXIT_STOP_LOSS_PCT and entry quality.`,
      );
    }
    if (hedges.length >= 3) {
      suggestedIssues.push(
        `${hedges.length} hedge leg(s) logged (total hedge cost ~$${hedgeTotalCost.toFixed(2)}) — review late-game hedge sizing and EXIT_HEDGE_* settings.`,
      );
    }
    if (settles.length >= 5 && settlementTotalPnl < 0) {
      suggestedIssues.push(
        `${settles.length} settlement logs net $${settlementTotalPnl.toFixed(2)} — aggregate held-to-settle outcomes are negative; compare with exit-by-reason table.`,
      );
    }
    const timeExits = exitsByReason.find((r) => r.exitTag === "time_exit");
    if (timeExits && timeExits.count >= 3 && timeExits.avgPnl < 0) {
      suggestedIssues.push(
        `Time exits (${timeExits.count}) avg P&L $${timeExits.avgPnl.toFixed(2)} — consider close-deadline vs entry timing (EXIT_CLOSE_DEADLINE_MINUTES).`,
      );
    }
    const trail = exitsByReason.find((r) => r.exitTag === "trailing_stop");
    if (trail && trail.count >= 4 && trail.totalPnl < 0) {
      suggestedIssues.push(
        `Trailing stops (${trail.count}) sum to $${trail.totalPnl.toFixed(2)} — giveback exits may be too tight (EXIT_TRAIL_*).`,
      );
    }
  }

  return {
    totalDocuments: logs.length,
    queryNote,
    byKind,
    paperCount,
    liveCount,
    exitsByReason,
    entriesByStrategy,
    arb: {
      entries: arbEntries,
      failed: arbFailed,
      failRate: arbTotal > 0 ? arbFailed / arbTotal : null,
    },
    hedges: {
      count: hedges.length,
      totalCost: hedgeTotalCost,
      avgCost: hedges.length ? hedgeTotalCost / hedges.length : 0,
    },
    settlements: {
      count: settles.length,
      totalPnl: settlementTotalPnl,
      resultYes,
      resultNo,
      avgPnl: setPnls.length ? settlementTotalPnl / setPnls.length : 0,
    },
    suggestedIssues,
  };
}

function buildActivityTradeCorrelations(
  logs: ActivityLogEntry[],
  trades: TradeRecord[],
): TradeAnalysisReport["activityTradeCorrelations"] {
  const settledIds = new Set(
    trades
      .filter((t) => t.status === "settled" && t.pnl !== null)
      .map((t) => t.id),
  );
  const entryTradeIds = new Set(
    logs.filter((l) => l.kind === "entry" && l.tradeId).map((l) => l.tradeId!),
  );
  const exitTradeIds = new Set(
    logs.filter((l) => l.kind === "exit" && l.tradeId).map((l) => l.tradeId!),
  );
  const settlementTickers = new Set(
    logs.filter((l) => l.kind === "settlement").map((l) => l.ticker),
  );

  let withEntryLog = 0;
  let withExitLog = 0;
  for (const id of settledIds) {
    if (entryTradeIds.has(id)) withEntryLog++;
    if (exitTradeIds.has(id)) withExitLog++;
  }

  let withSettlementLogByTicker = 0;
  for (const t of trades) {
    if (t.status === "settled" && settlementTickers.has(t.ticker)) {
      withSettlementLogByTicker++;
    }
  }

  return {
    settledTradeIds: settledIds.size,
    withEntryLog,
    withExitLog,
    withSettlementLogByTicker,
  };
}

function fmtMoney(n: number): string {
  return n >= 0 ? `$${n.toFixed(2)}` : `-$${Math.abs(n).toFixed(2)}`;
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

/** Fixed-width for monospace tables; truncate with ellipsis. */
function rpadCell(s: string, width: number): string {
  if (s.length <= width) return s + " ".repeat(width - s.length);
  return `${s.slice(0, Math.max(0, width - 1))}…`;
}

function printBucketTable(title: string, rows: BucketRow[]): void {
  const data = rows.filter((r) => r.count > 0);
  console.log(`\n--- ${title} ---`);
  if (data.length === 0) {
    console.log("  (no rows)");
    return;
  }
  const W = 26;
  console.log(
    `  ${rpadCell("Bucket", W)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"Total".padStart(10)}  ${"Avg".padStart(9)}  Edge`,
  );
  console.log(`  ${"-".repeat(92)}`);
  for (const r of data) {
    console.log(
      `  ${rpadCell(r.bucket, W)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}  ${fmtMoney(r.avgPnl).padStart(9)}  ${r.avgEdgePct.toFixed(1)}%`,
    );
  }
}

function printRankedBucketTable(
  title: string,
  rows: RankedEntryHourRow[],
  bucketColumnLabel: string,
): void {
  console.log(`\n--- ${title} ---`);
  if (rows.length === 0) {
    console.log("  (no rows)");
    return;
  }
  const W = 26;
  console.log(
    `  ${"#".padStart(3)}  ${rpadCell(bucketColumnLabel, W)} ${"n".padStart(4)}  ${"%all".padStart(5)}  ${"Win%".padStart(6)}  ${"Total".padStart(10)}  ${"Avg".padStart(9)}  Edge`,
  );
  console.log(`  ${"-".repeat(102)}`);
  for (const r of rows) {
    const pctAll = `${r.pctOfSettled.toFixed(1)}%`;
    console.log(
      `  ${String(r.rank).padStart(3)}  ${rpadCell(r.bucket, W)} ${String(r.count).padStart(4)}  ${pctAll.padStart(5)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}  ${fmtMoney(r.avgPnl).padStart(9)}  ${r.avgEdgePct.toFixed(1)}%`,
    );
  }
}

function printHighlights(
  label: string,
  trades: Array<{
    pnl: number;
    edgePct: number;
    totalFees: number;
    effectiveEntryPrice: number | null;
    ticker: string;
  }>,
): void {
  console.log(`\n  ${label}`);
  for (const t of trades) {
    const ep = t.effectiveEntryPrice;
    const epStr = ep !== null ? ` entry~${ep.toFixed(2)}` : "";
    console.log(
      `    ${fmtMoney(t.pnl).padStart(10)}  edge ${t.edgePct.toFixed(1).padStart(5)}%${epStr}  fee ${fmtMoney(t.totalFees).padStart(9)}  ${t.ticker.slice(0, 44)}`,
    );
  }
}

function printReport(report: TradeAnalysisReport): void {
  const outName =
    report.outputPath.split(/[/\\]/).pop() ?? "trade-analysis.json";

  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║ KALSHI TRADER — TRADE ANALYSIS                           ║");
  console.log("╚══════════════════════════════════════════════════════════╝");
  console.log(`  Project:    ${report.projectId}`);
  console.log(`  Documents:  ${report.summary.totalDocuments}`);
  console.log(`  JSON:       ${report.outputPath}`);

  console.log("\n--- By status ---");
  for (const [k, v] of Object.entries(report.summary.byStatus).sort(
    (a, b) => b[1] - a[1],
  )) {
    console.log(`  ${k.padEnd(12)} ${v}`);
  }

  const s = report.settled;
  console.log("\n--- Settled performance ---");
  if (!s) {
    console.log("  No settled trades with P&L.");
  } else {
    console.log(`  Count:     ${s.count}`);
    console.log(`  W / L / —: ${s.wins} / ${s.losses} / ${s.flat}`);
    console.log(`  Win rate:  ${pct(s.winRate)}`);
    console.log(`  Total P&L: ${fmtMoney(s.totalPnl)}`);
    console.log(`  Avg/trade: ${fmtMoney(s.avgPnl)}`);
    console.log(
      `  Fees:      ${fmtMoney(s.totalFees)}  (${pct(s.feeToCostRatio)} of gross cost)`,
    );
    console.log(`  Avg edge:  ${s.avgEdgePct.toFixed(2)}% (reported at entry)`);
    console.log(
      `  Avg win ${fmtMoney(s.avgWin)}  ·  Avg loss ${fmtMoney(s.avgLoss)}`,
    );
    if (s.avgEdgeWinners !== null || s.avgEdgeLosers !== null) {
      console.log(
        `  Edge winners: ${s.avgEdgeWinners?.toFixed(2) ?? "—"}%  ·  losers: ${s.avgEdgeLosers?.toFixed(2) ?? "—"}%`,
      );
    }
    printHighlights("Worst 5 (settled)", s.worst5);
    printHighlights("Best 5 (settled)", s.best5);
  }

  if (s) {
    printBucketTable(
      "By reported edge % (settled)",
      report.buckets.byReportedEdgePct,
    );
    if (report.edgeHighLowNote) {
      console.log(`\n  Note: ${report.edgeHighLowNote}`);
    }

    printBucketTable(
      "By effective entry price (settled)",
      report.buckets.byEffectiveEntryPrice,
    );
    printBucketTable(
      "By time to market close at entry (settled)",
      report.buckets.byTimeToCloseAtEntry,
    );
    printBucketTable(
      "By entry hour (ET, settled)",
      report.buckets.byEntryHourEt,
    );
    printBucketTable(
      "By entry hour-of-day ET (settled)",
      report.buckets.byEntryHourOfDayEt,
    );
    if (report.entryHourOfDayEtRankings) {
      printRankedBucketTable(
        "Entry hour-of-day ET (settled) — ranked by trade count ↓",
        report.entryHourOfDayEtRankings.byTradeCount,
        "Hour (ET)",
      );
      printRankedBucketTable(
        "Entry hour-of-day ET (settled) — ranked by total P&L (best → worst)",
        report.entryHourOfDayEtRankings.byTotalPnlDesc,
        "Hour (ET)",
      );
    }
    printBucketTable(
      "By entry day-of-week ET (settled, Mon–Sun)",
      report.buckets.byEntryDayOfWeekEt,
    );
    if (report.entryDayOfWeekEtRankings) {
      printRankedBucketTable(
        "Entry day-of-week ET (settled) — most trades first",
        report.entryDayOfWeekEtRankings.mostTradesFirst,
        "Day (ET)",
      );
      printRankedBucketTable(
        "Entry day-of-week ET (settled) — least trades first",
        report.entryDayOfWeekEtRankings.leastTradesFirst,
        "Day (ET)",
      );
    }
    printBucketTable(
      "By entry date ET (settled)",
      report.buckets.byEntryDateEt,
    );

    console.log("\n--- By asset prefix (settled, best → worst P&L) ---");
    console.log(
      `  ${"Prefix".padEnd(12)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"P&L".padStart(10)}`,
    );
    console.log(`  ${"-".repeat(42)}`);
    for (const r of report.byAssetPrefix) {
      console.log(
        `  ${r.prefix.padEnd(12)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}`,
      );
    }

    console.log(
      "\n--- By asset prefix (settled, best → worst P&L) — last 14 days (entry time) ---",
    );
    console.log(
      `  Entry createdAt >= ${report.assetPrefixLast14DaysMeta.entryCreatedAtGte} (as of ${report.assetPrefixLast14DaysMeta.asOf})`,
    );
    if (report.assetPrefixLast14DaysMeta.settledTradesInWindow === 0) {
      console.log("  (no settled trades with entry in the last 14 days)");
    } else {
      console.log(
        `  ${"Prefix".padEnd(12)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"P&L".padStart(10)}`,
      );
      console.log(`  ${"-".repeat(42)}`);
      for (const r of report.byAssetPrefixLast14Days) {
        console.log(
          `  ${r.prefix.padEnd(12)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}`,
        );
      }
    }
  }
}

function buildReport(
  trades: TradeRecord[],
  activityLogRows: ActivityLogEntry[],
  activityQueryNote: string | null,
  projectId: string,
  outputPath: string,
): TradeAnalysisReport {
  const reportAsOfMs = Date.now();
  const cli = buildCliPrintModel(trades, {
    projectId,
    outputPath,
    reportAsOfMs,
  });

  const settled = trades.filter(
    (t): t is Settled => t.status === "settled" && t.pnl !== null,
  );
  const open = trades.filter(
    (t) => t.status === "open" || t.status === "partial",
  );
  const failed = trades.filter((t) => t.status === "failed");

  const byStrat = new Map<string, TradeRecord[]>();
  for (const t of trades) {
    const k = t.strategy ?? "(none)";
    if (!byStrat.has(k)) byStrat.set(k, []);
    byStrat.get(k)!.push(t);
  }
  const byStrategy = [...byStrat.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([strategy, list]) => {
      const s = list.filter(
        (t) => t.status === "settled" && t.pnl !== null,
      ) as Settled[];
      return {
        strategy,
        totalTrades: list.length,
        settledCount: s.length,
        totalPnl: s.reduce((a, t) => a + t.pnl, 0),
      };
    });

  const reasonMap = bucketBy(
    settled,
    (t) =>
      (t as TradeRecord & { entryReason?: string }).entryReason ?? "(none)",
  );
  const byEntryReason = [...reasonMap.entries()]
    .filter(([, arr]) => arr.length > 0)
    .map(([reason, arr]) => ({
      reason,
      count: arr.length,
      winRate: arr.filter((t) => t.pnl > 0).length / arr.length,
      totalPnl: arr.reduce((a, t) => a + t.pnl, 0),
    }))
    .sort((a, b) => a.totalPnl - b.totalPnl);

  const settledExitPath = buildSettledExitPath(settled, activityLogRows);
  const byHeldSide = buildByHeldSide(settled);
  const byTopUpEntry = buildByTopUpEntry(settled);
  const losingExitsByReason = buildLosingExitsByReason(activityLogRows);
  const exitPeakRoiWinnersVsLosers =
    buildExitPeakRoiWinnersVsLosers(activityLogRows);

  const activityLogs = buildActivityLogsReport(
    activityLogRows,
    activityQueryNote,
  );
  const activityTradeCorrelations = buildActivityTradeCorrelations(
    activityLogRows,
    trades,
  );

  const positionSizingRetro =
    settled.length > 0
      ? buildPositionSizingRetro(settled, activityLogRows)
      : null;

  return {
    generatedAt: cli.generatedAt,
    projectId: cli.projectId,
    outputPath: cli.outputPath,
    summary: cli.summary,
    settled: cli.settled,
    buckets: cli.buckets,
    entryHourOfDayEtRankings: cli.entryHourOfDayEtRankings,
    entryDayOfWeekEtRankings: cli.entryDayOfWeekEtRankings,
    edgeHighLowNote: cli.edgeHighLowNote,
    edgeDeciles: settled.length ? buildEdgeDeciles(settled) : null,
    byAssetPrefix: cli.byAssetPrefix,
    byAssetPrefixLast14Days: cli.byAssetPrefixLast14Days,
    assetPrefixLast14DaysMeta: cli.assetPrefixLast14DaysMeta,
    byStrategy,
    byEntryReason,
    byHeldSide,
    byTopUpEntry,
    settledExitPath,
    losingExitsByReason,
    exitPeakRoiWinnersVsLosers,
    open: {
      count: open.length,
      totalCost: open.reduce((a, t) => a + t.totalCost, 0),
      totalFees: open.reduce((a, t) => a + t.totalFees, 0),
    },
    failedCount: failed.length,
    activityTradeCorrelations,
    activityLogs,
    positionSizingRetro,
  };
}

async function main(): Promise<void> {
  initAdmin();
  const projectId =
    process.env.GCLOUD_PROJECT ??
    process.env.GOOGLE_CLOUD_PROJECT ??
    DEFAULT_PROJECT;
  const outputPath = defaultReportPath();

  const db = admin.firestore();
  const snap = await db.collection("trades").orderBy("createdAt", "desc").get();
  const trades: TradeRecord[] = snap.docs.map((d) => asTrade(d.id, d.data()));

  const maxLogsRaw = process.env.ACTIVITY_LOGS_MAX;
  const maxLogs =
    maxLogsRaw !== undefined && maxLogsRaw !== ""
      ? Math.max(0, parseInt(maxLogsRaw, 10) || 0)
      : 20_000;

  let activityLogRows: ActivityLogEntry[] = [];
  let activityQueryNote: string | null = null;
  try {
    let q: admin.firestore.Query = db
      .collection("activityLogs")
      .orderBy("createdAt", "desc");
    if (maxLogs > 0) {
      q = q.limit(maxLogs);
      activityQueryNote = `latest ${maxLogs} by createdAt`;
    }
    const logSnap = await q.get();
    activityLogRows = logSnap.docs.map((d) => asActivityLog(d.id, d.data()));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    activityQueryNote = `fetch failed: ${msg}`;
    console.warn(
      "activityLogs query failed (continuing with trades only):",
      msg,
    );
  }

  const report = buildReport(
    trades,
    activityLogRows,
    activityQueryNote,
    projectId,
    outputPath,
  );
  printReport(report);

  const dir = path.dirname(outputPath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2), "utf8");
  console.log(`\nWrote ${outputPath}\n`);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("default credentials") || msg.includes("Could not load")) {
    console.error(`
Auth failed. Use one of:

  • Place service-account.json in the functions/ directory (next to package.json), or
  • export GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json, or
  • gcloud auth application-default login

Optional: export GCLOUD_PROJECT=kalshi-trader-1476b
`);
  }
  console.error(err);
  process.exit(1);
});

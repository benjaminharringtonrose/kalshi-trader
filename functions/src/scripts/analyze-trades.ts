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
 * Includes `positionSizingRetro`: counterfactual contract counts for `edge` vs `trend_spread`
 * using `tradeAnalysisSizingFromEnv()` (momentum env vars + `MAX_POSITION_SIZE` — **no `KALSHI_API_KEY`**
 * required) and entry activity `context` (`impliedYesAsk` / `impliedNoAsk`, optional `sizingStrength`,
 * `combinedSpreadAtEntry`).
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import { tradeAnalysisSizingFromEnv } from "../config";
import { combinedSpread, resolvePositionSize } from "../strategies/ev-directional";
import type { TradeRecord, ActivityLogEntry, ActivityLogKind } from "../types";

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
    byEntryDateEt: BucketRow[];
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
  byAssetPrefix: Array<{
    prefix: string;
    count: number;
    winRate: number;
    totalPnl: number;
  }>;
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
  interpretation: string[];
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

function effectiveEntryPrice(t: TradeRecord): number | null {
  if (t.yesContracts > 0 && t.noContracts === 0) return t.yesPrice;
  if (t.noContracts > 0 && t.yesContracts === 0) return t.noPrice;
  if (t.yesContracts > 0 && t.noContracts > 0) {
    const y = t.yesContracts * t.yesPrice;
    const n = t.noContracts * t.noPrice;
    return (y + n) / (t.yesContracts + t.noContracts);
  }
  return null;
}

function assetPrefix(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  const stripped = first.replace(/\d+[Mm]$/, "");
  return stripped || first;
}

function minutesToClose(t: TradeRecord): number | null {
  if (!t.marketCloseAt || !t.createdAt) return null;
  const closeMs = new Date(t.marketCloseAt).getTime();
  const openMs = new Date(t.createdAt).getTime();
  if (!Number.isFinite(closeMs) || !Number.isFinite(openMs)) return null;
  return (closeMs - openMs) / 60_000;
}

const ET_PARTS_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hourCycle: "h23",
});

function hourEt(iso: string): number | null {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  const parts = ET_PARTS_FMT.formatToParts(new Date(ms));
  const hourPart = parts.find((p) => p.type === "hour")?.value;
  const h = hourPart ? Number(hourPart) : NaN;
  return Number.isFinite(h) ? h : null;
}

function hourOfDayEtLabel(iso: string): string {
  const h = hourEt(iso);
  if (h === null || h < 0) return "unknown";
  return `ET ${hour12AmPm(h)}`;
}

function entryDateEt(iso: string): string {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "unknown";
  const parts = ET_PARTS_FMT.formatToParts(new Date(ms));
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (!year || !month || !day) return "unknown";
  return `${year}-${month}-${day}`;
}

function edgeBucket(edge: number): string {
  if (edge < 5) return "[0, 5)%";
  if (edge < 10) return "[5, 10)%";
  if (edge < 15) return "[10, 15)%";
  if (edge < 20) return "[15, 20)%";
  return "[20+,)%";
}

function priceBucket(p: number): string {
  if (p < 0.55) return "[0, 0.55)";
  if (p < 0.65) return "[0.55, 0.65)";
  if (p < 0.75) return "[0.65, 0.75)";
  if (p < 0.82) return "[0.75, 0.82)";
  if (p < 0.88) return "[0.82, 0.88)";
  if (p < 0.95) return "[0.88, 0.95)";
  return "[0.95, 1]";
}

function ttcBucket(min: number | null): string {
  if (min === null || !Number.isFinite(min)) return "unknown";
  if (min < 3) return "<3m";
  if (min < 7) return "3–7m";
  if (min < 15) return "7–15m";
  if (min < 30) return "15–30m";
  if (min < 60) return "30–60m";
  return "60m+";
}

function hourBlockEt(h: number | null): string {
  if (h === null || h < 0) return "unknown";
  if (h < 6) return "ET 12 AM–5 AM";
  if (h < 12) return "ET 6 AM–11 AM";
  if (h < 18) return "ET 12 PM–5 PM";
  return "ET 6 PM–11 PM";
}

function hour12AmPm(hour24: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const ampm = h < 12 ? "AM" : "PM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12} ${ampm}`;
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
  if (n === 0)
    return { count: 0, wins: 0, winRate: 0, totalPnl: 0, avgPnl: 0 };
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
    logs
      .filter((l) => l.kind === "exit" && l.tradeId)
      .map((l) => l.tradeId!),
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

function buildByHeldSide(settled: Settled[]): TradeAnalysisReport["byHeldSide"] {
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
      l.kind === "exit" &&
      l.pnl !== null &&
      l.pnl !== undefined &&
      l.pnl < 0,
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

function rowFromList(bucket: string, list: Settled[]): BucketRow {
  const n = list.length;
  if (n === 0) {
    return {
      bucket,
      count: 0,
      wins: 0,
      winRate: 0,
      totalPnl: 0,
      avgPnl: 0,
      avgEdgePct: 0,
    };
  }
  const wins = list.filter((t) => t.pnl > 0).length;
  const totalPnl = list.reduce((a, t) => a + t.pnl, 0);
  return {
    bucket,
    count: n,
    wins,
    winRate: wins / n,
    totalPnl,
    avgPnl: totalPnl / n,
    avgEdgePct: list.reduce((a, t) => a + t.edgePct, 0) / n,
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

function edgeHighLowNote(edgeMap: Map<string, Settled[]>): string | null {
  const hiKeys = ["[15, 20)%", "[20+,)%"] as const;
  const loKeys = ["[0, 5)%", "[5, 10)%"] as const;
  let hiPnl = 0;
  let hiN = 0;
  let loPnl = 0;
  let loN = 0;
  for (const k of hiKeys) {
    const arr = edgeMap.get(k);
    if (arr) {
      hiN += arr.length;
      hiPnl += arr.reduce((a, t) => a + t.pnl, 0);
    }
  }
  for (const k of loKeys) {
    const arr = edgeMap.get(k);
    if (arr) {
      loN += arr.length;
      loPnl += arr.reduce((a, t) => a + t.pnl, 0);
    }
  }
  if (hiN >= 5 && loN >= 5 && hiPnl < loPnl) {
    return "High edge buckets (15%+) underperform low buckets (0–10%) on total P&L — reported edge may not predict settlement.";
  }
  return null;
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

function toHighlight(t: Settled): TradeHighlight {
  return {
    id: t.id,
    ticker: t.ticker,
    pnl: t.pnl,
    edgePct: t.edgePct,
    totalFees: t.totalFees,
    effectiveEntryPrice: effectiveEntryPrice(t),
  };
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
      t.yesContracts > 0 ? t.yesContracts : t.noContracts > 0 ? t.noContracts : 0;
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
        .filter((x): x is number => typeof x === "number" && Number.isFinite(x));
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
  const outName = report.outputPath.split(/[/\\]/).pop() ?? "trade-analysis.json";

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
    console.log(`  Fees:      ${fmtMoney(s.totalFees)}  (${pct(s.feeToCostRatio)} of gross cost)`);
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
    printBucketTable("By reported edge % (settled)", report.buckets.byReportedEdgePct);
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
    printBucketTable("By entry hour (ET, settled)", report.buckets.byEntryHourEt);
    printBucketTable(
      "By entry hour-of-day ET (settled)",
      report.buckets.byEntryHourOfDayEt,
    );
    printBucketTable("By entry date ET (settled)", report.buckets.byEntryDateEt);

    console.log("\n--- Edge deciles (settled, D1 = lowest edge) ---");
    if (!report.edgeDeciles) {
      console.log("  Need at least 10 settled trades for deciles.");
    } else {
      console.log(
        `  ${"Dec".padEnd(4)} ${"Edge range %".padEnd(18)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"Total".padStart(10)}`,
      );
      console.log(`  ${"-".repeat(58)}`);
      for (const d of report.edgeDeciles) {
        const range = `${d.edgeMin.toFixed(1)}–${d.edgeMax.toFixed(1)}`;
        console.log(
          `  D${d.decile}  ${range.padEnd(16)} ${String(d.count).padStart(4)}  ${pct(d.winRate).padStart(6)}  ${fmtMoney(d.totalPnl).padStart(10)}`,
        );
      }
    }

    console.log("\n--- By asset prefix (settled) ---");
    console.log(
      `  ${"Prefix".padEnd(12)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"P&L".padStart(10)}`,
    );
    console.log(`  ${"-".repeat(42)}`);
    for (const r of report.byAssetPrefix) {
      console.log(
        `  ${r.prefix.padEnd(12)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}`,
      );
    }
  }

  console.log("\n--- By strategy (all trades) ---");
  for (const r of report.byStrategy) {
    console.log(
      `  ${r.strategy}: ${r.totalTrades} trades, ${r.settledCount} settled → ${fmtMoney(r.totalPnl)}`,
    );
  }

  if (report.positionSizingRetro) {
    const ps = report.positionSizingRetro;
    console.log("\n--- Position sizing retro (edge vs trend+spread) ---");
    console.log(`  ${ps.note}`);
    console.log(
      `  Matched (custom, entry + book): ${ps.matchedForCompare}`,
    );
    const sk = ps.skipped;
    console.log(
      `  Skipped: no entry ${sk.noEntryRow} · non-custom/arb ${sk.notDirectionalStrategy} · missing book ${sk.missingImpliedBook}`,
    );
    const ss = ps.strengthSource;
    console.log(
      `  Strength: context ${ss.fromSignalContext} · parsed reason ${ss.fromParsedReason} · imputed 0.5 → ${ss.imputedNeutral}`,
    );
    const cu = ps.configUsed;
    console.log("  Config (current env):");
    console.log(
      `    mode=${cu.positionSizingMode}  minEdge=${cu.minEdgePct}%  maxSpread=${cu.maxSpread}`,
    );
    console.log(
      `    trendWt=${cu.positionSizingTrendWeight}  spreadRef=${cu.positionSizingSpreadRef}`,
    );
    console.log(
      `    contracts [${cu.minPositionSize}, ${cu.maxPositionSize}]`,
    );
    const ag = ps.aggregates;
    if (ps.matchedForCompare > 0) {
      console.log(
        `  Avg contracts (actual): ${ag.avgContractsActual?.toFixed(2) ?? "—"}`,
      );
      console.log(
        `  Avg size: edge mode ${ag.avgSizeEdgeMode?.toFixed(2) ?? "—"}  ·  trend_spread ${ag.avgSizeTrendSpreadMode?.toFixed(2) ?? "—"}`,
      );
      console.log(
        `  Avg |edge−trend| contracts: ${ag.avgAbsDeltaEdgeMinusTrend?.toFixed(2) ?? "—"}  (trend>edge ${ag.countTrendLarger} · edge>trend ${ag.countEdgeLarger} · tie ${ag.countEqual})`,
      );
    }
    if (ps.exploratoryPnLWhenTrendSizeGtEdge) {
      const x = ps.exploratoryPnLWhenTrendSizeGtEdge;
      console.log(
        `  Exploratory P&L if trend size > edge: n=${x.count}  total ${fmtMoney(x.totalPnl)}  avg ${fmtMoney(x.avgPnl)}`,
      );
    }
    if (ps.exploratoryPnLWhenTrendSizeLteEdge) {
      const x = ps.exploratoryPnLWhenTrendSizeLteEdge;
      console.log(
        `  Exploratory P&L if trend size ≤ edge (or tie): n=${x.count}  total ${fmtMoney(x.totalPnl)}  avg ${fmtMoney(x.avgPnl)}`,
      );
    }
  }

  if (report.byEntryReason.length > 0) {
    const reasons = [...report.byEntryReason];
    const byCount = [...reasons].sort((a, b) => b.count - a.count);
    const byLoss = [...reasons].sort((a, b) => a.totalPnl - b.totalPnl);
    const byGain = [...reasons].sort((a, b) => b.totalPnl - a.totalPnl);
    const W = 52;
    const printReasonRows = (
      header: string,
      slice: typeof reasons,
    ): void => {
      console.log(`\n  ${header}`);
      console.log(
        `  ${rpadCell("Reason (truncated)", W)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"P&L".padStart(10)}`,
      );
      console.log(`  ${"-".repeat(78)}`);
      for (const r of slice) {
        console.log(
          `  ${rpadCell(r.reason, W)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}`,
        );
      }
    };

    console.log("\n--- By entry reason (settled) — summary ---");
    console.log(
      `  Unique reason strings: ${reasons.length}  (full list in ${outName})`,
    );
    printReasonRows(
      `Top ${Math.min(20, reasons.length)} by trade count`,
      byCount.slice(0, 20),
    );
    printReasonRows(
      `Worst ${Math.min(12, reasons.length)} by total P&L`,
      byLoss.slice(0, 12),
    );
    printReasonRows(
      `Best ${Math.min(12, reasons.length)} by total P&L`,
      byGain.slice(0, 12),
    );
    console.log(
      `\n  Full list: ${reasons.length} rows in JSON → byEntryReason in ${outName}`,
    );
  }

  if (report.byHeldSide.length > 0) {
    console.log("\n--- By held side (settled, YES/NO/both=arb) ---");
    console.log(
      `  ${"Side".padEnd(6)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"Avg".padStart(9)}  ${"P&L".padStart(10)}`,
    );
    console.log(`  ${"-".repeat(48)}`);
    for (const r of report.byHeldSide) {
      console.log(
        `  ${r.side.padEnd(6)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.avgPnl).padStart(9)}  ${fmtMoney(r.totalPnl).padStart(10)}`,
      );
    }
  }

  if (report.byTopUpEntry.length > 0) {
    console.log("\n--- Top-up vs initial entry (settled) ---");
    console.log(
      `  ${"Kind".padEnd(10)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"Avg".padStart(9)}  ${"P&L".padStart(10)}`,
    );
    console.log(`  ${"-".repeat(52)}`);
    for (const r of report.byTopUpEntry) {
      const label = r.flavor === "top_up" ? "top-up" : "initial";
      console.log(
        `  ${label.padEnd(10)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.avgPnl).padStart(9)}  ${fmtMoney(r.totalPnl).padStart(10)}`,
      );
    }
  }

  if (report.settledExitPath) {
    const p = report.settledExitPath;
    console.log("\n--- Settled: exit log vs hold-to-settle (by tradeId) ---");
    console.log(
      `  ${"".padEnd(18)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"Avg".padStart(9)}  ${"P&L".padStart(10)}`,
    );
    console.log(`  ${"-".repeat(58)}`);
    console.log(
      `  ${"With exit row".padEnd(18)} ${String(p.withExitLog.count).padStart(4)}  ${pct(p.withExitLog.winRate).padStart(6)}  ${fmtMoney(p.withExitLog.avgPnl).padStart(9)}  ${fmtMoney(p.withExitLog.totalPnl).padStart(10)}`,
    );
    console.log(
      `  ${"No exit row".padEnd(18)} ${String(p.withoutExitLog.count).padStart(4)}  ${pct(p.withoutExitLog.winRate).padStart(6)}  ${fmtMoney(p.withoutExitLog.avgPnl).padStart(9)}  ${fmtMoney(p.withoutExitLog.totalPnl).padStart(10)}`,
    );
  }

  if (report.losingExitsByReason.length > 0) {
    console.log("\n--- Losing exits only (activityLogs, by reason) ---");
    console.log(
      `  ${"Reason".padEnd(18)} ${"n".padStart(3)}  ${"Total".padStart(10)}  ${"Avg".padStart(9)}  Peak`,
    );
    console.log(`  ${"-".repeat(62)}`);
    for (const r of report.losingExitsByReason) {
      const pk =
        r.avgPeakRoi !== null ? `${r.avgPeakRoi.toFixed(1)}%` : "—";
      console.log(
        `  ${r.exitTag.padEnd(18)} ${String(r.count).padStart(3)}  ${fmtMoney(r.totalPnl).padStart(10)}  ${fmtMoney(r.avgPnl).padStart(9)}  ${pk.padStart(6)}`,
      );
    }
  }

  if (report.exitPeakRoiWinnersVsLosers) {
    const x = report.exitPeakRoiWinnersVsLosers;
    console.log("\n--- Exit peak ROI (winners vs losers, activityLogs) ---");
    console.log(
      `  Winning exits: ${x.winningExits}  avg peak ${x.avgPeakWinners !== null ? `${x.avgPeakWinners.toFixed(1)}%` : "n/a"}`,
    );
    console.log(
      `  Losing exits:  ${x.losingExits}  avg peak ${x.avgPeakLosers !== null ? `${x.avgPeakLosers.toFixed(1)}%` : "n/a"}`,
    );
  }

  console.log("\n--- Open / working ---");
  console.log(`  Open + partial: ${report.open.count}`);
  if (report.open.count) {
    console.log(
      `  Notional (totalCost): ${fmtMoney(report.open.totalCost)}  fees: ${fmtMoney(report.open.totalFees)}`,
    );
  }
  if (report.failedCount) console.log(`\n  Failed: ${report.failedCount}`);

  const al = report.activityLogs;
  console.log("\n--- Activity logs (Firestore) ---");
  console.log(
    `  Documents fetched: ${al.totalDocuments}${al.queryNote ? ` (${al.queryNote})` : ""}`,
  );
  if (al.totalDocuments > 0) {
    console.log(`  Paper vs live rows: ${al.paperCount} / ${al.liveCount}`);
    console.log("  By kind:");
    for (const [k, v] of Object.entries(al.byKind).sort(
      (a, b) => b[1] - a[1],
    )) {
      console.log(`    ${k}: ${v}`);
    }
    if (al.exitsByReason.length > 0) {
      console.log("\n  Exits by reason (from activityLogs):");
      console.log(
        `    ${"Reason".padEnd(16)} ${"n".padStart(3)}  ${"Total".padStart(10)}  ${"Avg".padStart(9)}  Net%   Peak`,
      );
      console.log(`    ${"-".repeat(72)}`);
      for (const r of al.exitsByReason) {
        const np =
          r.avgNetProfitPct !== null ? `${r.avgNetProfitPct.toFixed(1)}%` : "—";
        const pk = r.avgPeakRoi !== null ? `${r.avgPeakRoi.toFixed(1)}%` : "—";
        console.log(
          `    ${r.exitTag.padEnd(16)} ${String(r.count).padStart(3)}  ${fmtMoney(r.totalPnl).padStart(10)}  ${fmtMoney(r.avgPnl).padStart(9)}  ${np.padStart(5)}  ${pk.padStart(5)}`,
        );
      }
    }
    if (al.entriesByStrategy.length > 0) {
      console.log("\n  Directional entries by strategy (activityLogs):");
      for (const r of al.entriesByStrategy) {
        console.log(
          `    ${r.strategy}: ${r.count}  avg edge ${r.avgEdgePct.toFixed(2)}%`,
        );
      }
    }
    console.log(
      `\n  Arb: ${al.arb.entries} entries, ${al.arb.failed} failed` +
        (al.arb.failRate !== null
          ? ` (fail rate ${pct(al.arb.failRate)})`
          : ""),
    );
    console.log(
      `  Hedges: ${al.hedges.count}  total cost ${fmtMoney(al.hedges.totalCost)}  avg/hedge ${fmtMoney(al.hedges.avgCost)}`,
    );
    console.log(
      `  Settlements: ${al.settlements.count}  total P&L ${fmtMoney(al.settlements.totalPnl)}  (Kalshi yes/no: ${al.settlements.resultYes} / ${al.settlements.resultNo})`,
    );
    const corr = report.activityTradeCorrelations;
    console.log(
      `\n  Correlation hints: settled trades ${corr.settledTradeIds} — with entry log ${corr.withEntryLog}, exit log ${corr.withExitLog}, settlement-by-ticker match ${corr.withSettlementLogByTicker}`,
    );
  }

  console.log("\n--- Interpretation (trades + activityLogs) ---");
  for (const line of report.interpretation) {
    console.log(`  · ${line}`);
  }
  console.log("");
}

function buildReport(
  trades: TradeRecord[],
  activityLogRows: ActivityLogEntry[],
  activityQueryNote: string | null,
  projectId: string,
  outputPath: string,
): TradeAnalysisReport {
  const byStatus: Record<string, number> = {};
  for (const t of trades) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  }

  const settled = trades.filter(
    (t): t is Settled => t.status === "settled" && t.pnl !== null,
  );
  const open = trades.filter(
    (t) => t.status === "open" || t.status === "partial",
  );
  const failed = trades.filter((t) => t.status === "failed");

  const EDGE_ORDER = [
    "[0, 5)%",
    "[5, 10)%",
    "[10, 15)%",
    "[15, 20)%",
    "[20+,)%",
  ];
  const PRICE_ORDER = [
    "[0, 0.55)",
    "[0.55, 0.65)",
    "[0.65, 0.75)",
    "[0.75, 0.82)",
    "[0.82, 0.88)",
    "[0.88, 0.95)",
    "[0.95, 1]",
  ];
  const TTC_ORDER = [
    "<3m",
    "3–7m",
    "7–15m",
    "15–30m",
    "30–60m",
    "60m+",
    "unknown",
  ];
  const HOUR_ORDER = [
    "ET 12 AM–5 AM",
    "ET 6 AM–11 AM",
    "ET 12 PM–5 PM",
    "ET 6 PM–11 PM",
    "unknown",
  ];
  const HOUR_OF_DAY_ORDER = [
    "ET 12 AM",
    "ET 1 AM",
    "ET 2 AM",
    "ET 3 AM",
    "ET 4 AM",
    "ET 5 AM",
    "ET 6 AM",
    "ET 7 AM",
    "ET 8 AM",
    "ET 9 AM",
    "ET 10 AM",
    "ET 11 AM",
    "ET 12 PM",
    "ET 1 PM",
    "ET 2 PM",
    "ET 3 PM",
    "ET 4 PM",
    "ET 5 PM",
    "ET 6 PM",
    "ET 7 PM",
    "ET 8 PM",
    "ET 9 PM",
    "ET 10 PM",
    "ET 11 PM",
    "unknown",
  ];

  const edgeMap = bucketBy(settled, (t) => edgeBucket(t.edgePct));
  const byReportedEdgePct = EDGE_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => edgeBucket(t.edgePct) === b),
    ),
  );

  const entryRows: BucketRow[] = PRICE_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => {
        const p = effectiveEntryPrice(t);
        return p !== null && priceBucket(p) === b;
      }),
    ),
  );
  const noEntry = settled.filter((t) => effectiveEntryPrice(t) === null);
  if (noEntry.length) entryRows.push(rowFromList("no entry price", noEntry));

  const byTimeToCloseAtEntry = TTC_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => ttcBucket(minutesToClose(t)) === b),
    ),
  );
  const byEntryHourEt = HOUR_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => hourBlockEt(hourEt(t.createdAt)) === b),
    ),
  );
  const byEntryHourOfDayEt = HOUR_OF_DAY_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => hourOfDayEtLabel(t.createdAt) === b),
    ),
  );
  const byEntryDateEt = [...bucketBy(settled, (t) => entryDateEt(t.createdAt)).entries()]
    .sort((a, b) => {
      if (a[0] === "unknown" && b[0] !== "unknown") return 1;
      if (b[0] === "unknown" && a[0] !== "unknown") return -1;
      return a[0].localeCompare(b[0]);
    })
    .map(([d, arr]) => rowFromList(d, arr));

  let settledBlock: TradeAnalysisReport["settled"] = null;
  if (settled.length > 0) {
    const pnls = settled.map((t) => t.pnl);
    const wins = pnls.filter((p) => p > 0);
    const losses = pnls.filter((p) => p < 0);
    const breakeven = pnls.filter((p) => p === 0);
    const totalPnl = pnls.reduce((a, b) => a + b, 0);
    const totalFees = settled.reduce((a, t) => a + t.totalFees, 0);
    const totalCost = settled.reduce((a, t) => a + t.totalCost, 0);
    const winEdges = settled.filter((t) => t.pnl > 0).map((t) => t.edgePct);
    const lossEdges = settled.filter((t) => t.pnl < 0).map((t) => t.edgePct);
    const sortedByPnl = [...settled].sort((a, b) => a.pnl - b.pnl);

    settledBlock = {
      count: settled.length,
      wins: wins.length,
      losses: losses.length,
      flat: breakeven.length,
      winRate: wins.length / settled.length,
      totalPnl,
      avgPnl: totalPnl / settled.length,
      totalFees,
      totalCost,
      feeToCostRatio: totalCost > 0 ? totalFees / totalCost : 0,
      avgEdgePct: settled.reduce((a, t) => a + t.edgePct, 0) / settled.length,
      avgWin: wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length : 0,
      avgLoss: losses.length
        ? losses.reduce((a, b) => a + b, 0) / losses.length
        : 0,
      avgEdgeWinners: winEdges.length
        ? winEdges.reduce((a, b) => a + b, 0) / winEdges.length
        : null,
      avgEdgeLosers: lossEdges.length
        ? lossEdges.reduce((a, b) => a + b, 0) / lossEdges.length
        : null,
      worst5: sortedByPnl.slice(0, 5).map(toHighlight),
      best5: sortedByPnl.slice(-5).reverse().map(toHighlight),
    };
  }

  const m = bucketBy(settled, (t) => assetPrefix(t.ticker));
  const byAssetPrefix = [...m.entries()]
    .filter(([, arr]) => arr.length > 0)
    .map(([prefix, arr]) => ({
      prefix,
      count: arr.length,
      winRate: arr.filter((t) => t.pnl > 0).length / arr.length,
      totalPnl: arr.reduce((a, t) => a + t.pnl, 0),
    }))
    .sort((a, b) => a.totalPnl - b.totalPnl);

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
  const exitPeakRoiWinnersVsLosers = buildExitPeakRoiWinnersVsLosers(
    activityLogRows,
  );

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

  const interpretation: string[] = [];
  if (settled.length >= 3) {
    const feeRatio =
      settled.reduce((a, t) => a + t.totalCost, 0) > 0
        ? settled.reduce((a, t) => a + t.totalFees, 0) /
          settled.reduce((a, t) => a + t.totalCost, 0)
        : 0;
    interpretation.push(
      `Fees are ~${(feeRatio * 100).toFixed(2)}% of entry cost; expectancy must clear that plus adverse selection.`,
    );
    const wr = settled.filter((t) => t.pnl > 0).length / settled.length;
    if (wr < 0.45) {
      interpretation.push(
        "Win rate under 45% — review entry filters (edge, max ask, always-favorite off).",
      );
    }
    interpretation.push(
      "Use buckets in JSON to pause or tighten rules for the worst segments (prefix, hour, entry price, TTC).",
    );
  }

  interpretation.push(...activityLogs.suggestedIssues);

  if (settledExitPath && settledExitPath.withoutExitLog.count >= 5) {
    const wo = settledExitPath.withoutExitLog;
    const wx = settledExitPath.withExitLog;
    if (wo.avgPnl < wx.avgPnl - 0.25 && wo.count >= 3) {
      interpretation.push(
        `Held-to-settle (${wo.count}) avg ${fmtMoney(wo.avgPnl)} vs exited (${wx.count}) avg ${fmtMoney(wx.avgPnl)} — losses may cluster where no exit row exists for that tradeId.`,
      );
    }
  }

  if (
    exitPeakRoiWinnersVsLosers &&
    exitPeakRoiWinnersVsLosers.avgPeakLosers !== null &&
    exitPeakRoiWinnersVsLosers.avgPeakWinners !== null &&
    exitPeakRoiWinnersVsLosers.losingExits >= 4 &&
    exitPeakRoiWinnersVsLosers.avgPeakLosers >=
      exitPeakRoiWinnersVsLosers.avgPeakWinners * 0.9
  ) {
    interpretation.push(
      `Losing exits avg peak ROI ~${exitPeakRoiWinnersVsLosers.avgPeakLosers.toFixed(1)}% (winners ~${exitPeakRoiWinnersVsLosers.avgPeakWinners.toFixed(1)}%) — possible giveback; review reversal / trail / stop-loss tuning.`,
    );
  }

  const topSeg = byTopUpEntry.find((x) => x.flavor === "top_up");
  const initSeg = byTopUpEntry.find((x) => x.flavor === "initial");
  if (
    topSeg &&
    initSeg &&
    topSeg.count >= 3 &&
    topSeg.avgPnl < initSeg.avgPnl - 0.5
  ) {
    interpretation.push(
      `Top-up entries avg ${fmtMoney(topSeg.avgPnl)} vs initial ${fmtMoney(initSeg.avgPnl)} — adds may be worse than first fills.`,
    );
  }

  const yesSeg = byHeldSide.find((x) => x.side === "yes");
  const noSeg = byHeldSide.find((x) => x.side === "no");
  if (
    yesSeg &&
    noSeg &&
    yesSeg.count >= 5 &&
    noSeg.count >= 5 &&
    Math.abs(yesSeg.avgPnl - noSeg.avgPnl) > 1
  ) {
    const worse = yesSeg.avgPnl < noSeg.avgPnl ? "YES" : "NO";
    interpretation.push(
      `Asymmetric legs: YES avg ${fmtMoney(yesSeg.avgPnl)} (${yesSeg.count}n) vs NO ${fmtMoney(noSeg.avgPnl)} (${noSeg.count}n) — ${worse} side weaker; check bias vs spot/strike.`,
    );
  }

  if (
    activityLogRows.length > 0 &&
    activityTradeCorrelations.settledTradeIds > 0 &&
    activityTradeCorrelations.withExitLog <
      activityTradeCorrelations.settledTradeIds * 0.3
  ) {
    interpretation.push(
      "Few settled trades have a matching exit row in activityLogs — many outcomes may be settlement-only; compare `settlements` vs `exitsByReason` in JSON.",
    );
  }

  if (positionSizingRetro && positionSizingRetro.matchedForCompare >= 5) {
    const { aggregates } = positionSizingRetro;
    const ad = aggregates.avgAbsDeltaEdgeMinusTrend;
    if (ad !== null && ad >= 1) {
      interpretation.push(
        `Position sizing retro: avg |edge-mode − trend_spread mode| ≈ ${ad.toFixed(2)} contracts (${positionSizingRetro.matchedForCompare} matched entries). See positionSizingRetro in JSON; exploratory P&L splits are not causal.`,
      );
    }
    if (positionSizingRetro.strengthSource.imputedNeutral >= 3) {
      interpretation.push(
        "Many entry rows lack `sizingStrength` in context and no `trend up=` / `trend dn=` in reason — strength was imputed as 0.5 for retro. New entries log `sizingStrength` for tighter counterfactuals.",
      );
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    projectId,
    outputPath,
    summary: {
      totalDocuments: trades.length,
      byStatus,
    },
    settled: settledBlock,
    buckets: {
      byReportedEdgePct,
      byEffectiveEntryPrice: entryRows,
      byTimeToCloseAtEntry,
      byEntryHourEt,
      byEntryHourOfDayEt,
      byEntryDateEt,
    },
    edgeHighLowNote: settled.length ? edgeHighLowNote(edgeMap) : null,
    edgeDeciles: settled.length ? buildEdgeDeciles(settled) : null,
    byAssetPrefix,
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
    interpretation,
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
  console.log(`Wrote ${outputPath}\n`);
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

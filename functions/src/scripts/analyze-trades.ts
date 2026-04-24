/**
 * Fetch trades from Firestore, print a summary, and write analysis JSON.
 *
 * Auth: GOOGLE_APPLICATION_CREDENTIALS, or functions/service-account.json, or ADC.
 * Output: functions/reports/trade-analysis.json (override with TRADE_ANALYSIS_OUT)
 *
 * Run: cd functions && npm run analyze:trades
 *
 * Console + JSON include ranked **entry hour-of-day ET** (`entryHourOfDayEtRankings`) and
 * **entry day-of-week ET** (`entryDayOfWeekEtRankings`: most vs least trades).
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import type { TradeRecord } from "../types";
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
  open: {
    count: number;
    totalCost: number;
    totalFees: number;
  };
  failedCount: number;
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
    (t) =>
      t.status === "open" ||
      t.status === "partial" ||
      t.status === "pending",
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

  const byHeldSide = buildByHeldSide(settled);
  const byTopUpEntry = buildByTopUpEntry(settled);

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
    open: {
      count: open.length,
      totalCost: open.reduce((a, t) => a + t.totalCost, 0),
      totalFees: open.reduce((a, t) => a + t.totalFees, 0),
    },
    failedCount: failed.length,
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

  const report = buildReport(trades, projectId, outputPath);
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

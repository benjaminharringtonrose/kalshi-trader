/**
 * Fetch trades from Firestore, print a summary, and write analysis JSON.
 *
 * Auth: GOOGLE_APPLICATION_CREDENTIALS, or functions/service-account.json, or ADC.
 * Output: functions/reports/trade-analysis.json (override with TRADE_ANALYSIS_OUT)
 *
 * Run: cd functions && npm run analyze:trades
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import type { TradeRecord } from "../types";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

type Settled = TradeRecord & { pnl: number };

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
    byEntryHourUtc: BucketRow[];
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
  open: {
    count: number;
    totalCost: number;
    totalFees: number;
  };
  failedCount: number;
  interpretation: string[];
}

function defaultServiceAccountPath(): string {
  return path.resolve(__dirname, "..", "..", "service-account.json");
}

function defaultReportPath(): string {
  const override = process.env.TRADE_ANALYSIS_OUT?.trim();
  if (override) return path.isAbsolute(override) ? override : path.resolve(process.cwd(), override);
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

function hourUtc(iso: string): number | null {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).getUTCHours();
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

function hourBlock(h: number | null): string {
  if (h === null || h < 0) return "unknown";
  if (h < 6) return "UTC 00–05";
  if (h < 12) return "UTC 06–11";
  if (h < 18) return "UTC 12–17";
  return "UTC 18–23";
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

function fmtMoney(n: number): string {
  return n >= 0 ? `$${n.toFixed(2)}` : `-$${Math.abs(n).toFixed(2)}`;
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function printReport(report: TradeAnalysisReport): void {
  console.log("\n=== KALSHI TRADER — TRADE ANALYSIS ===\n");
  console.log(`Project: ${report.projectId}`);
  console.log(`Documents: ${report.summary.totalDocuments}\n`);

  console.log("--- By status ---");
  for (const [k, v] of Object.entries(report.summary.byStatus).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k}: ${v}`);
  }

  const s = report.settled;
  console.log("\n--- Settled performance ---");
  if (!s) {
    console.log("  No settled trades with P&L.");
  } else {
    console.log(`  Count: ${s.count}`);
    console.log(`  Wins / losses / flat: ${s.wins} / ${s.losses} / ${s.flat}`);
    console.log(`  Win rate: ${pct(s.winRate)}`);
    console.log(`  Total P&L: ${fmtMoney(s.totalPnl)}`);
    console.log(`  Avg P&L / trade: ${fmtMoney(s.avgPnl)}`);
    console.log(`  Total fees (settled): ${fmtMoney(s.totalFees)}`);
    console.log(`  Fees ÷ gross cost (settled): ${pct(s.feeToCostRatio)}`);
    console.log(`  Avg entry edge % (reported): ${s.avgEdgePct.toFixed(2)}%`);
    console.log(`  Avg win: ${fmtMoney(s.avgWin)}  |  Avg loss: ${fmtMoney(s.avgLoss)}`);
    if (s.avgEdgeWinners !== null) {
      console.log(`  Avg edge % (winners only): ${s.avgEdgeWinners.toFixed(2)}%`);
    }
    if (s.avgEdgeLosers !== null) {
      console.log(`  Avg edge % (losers only): ${s.avgEdgeLosers.toFixed(2)}%`);
    }
    console.log("\n  Worst 5 (settled):");
    for (const t of s.worst5) {
      const ep = t.effectiveEntryPrice;
      const epStr = ep !== null ? ` entry~${ep.toFixed(2)}` : "";
      console.log(
        `    ${fmtMoney(t.pnl)}  edge ${t.edgePct.toFixed(1)}%${epStr}  fee ${fmtMoney(t.totalFees)}  ${t.ticker.slice(0, 40)}`,
      );
    }
    console.log("\n  Best 5 (settled):");
    for (const t of s.best5) {
      const ep = t.effectiveEntryPrice;
      const epStr = ep !== null ? ` entry~${ep.toFixed(2)}` : "";
      console.log(
        `    ${fmtMoney(t.pnl)}  edge ${t.edgePct.toFixed(1)}%${epStr}  fee ${fmtMoney(t.totalFees)}  ${t.ticker.slice(0, 40)}`,
      );
    }
  }

  const printBuckets = (title: string, rows: BucketRow[]) => {
    console.log(`\n--- ${title} ---`);
    for (const r of rows) {
      if (r.count === 0) continue;
      console.log(
        `  ${r.bucket.padEnd(22)} n=${String(r.count).padStart(3)}  win ${pct(r.winRate).padStart(6)}  total ${fmtMoney(r.totalPnl).padStart(10)}  avg ${fmtMoney(r.avgPnl).padStart(9)}  avgEdge ${r.avgEdgePct.toFixed(1)}%`,
      );
    }
  };

  if (s) {
    printBuckets("By reported edge % (settled)", report.buckets.byReportedEdgePct);
    if (report.edgeHighLowNote) console.log(`\n  Note: ${report.edgeHighLowNote}`);

    printBuckets("By effective entry price (settled)", report.buckets.byEffectiveEntryPrice);
    printBuckets("By time to market close at entry (settled)", report.buckets.byTimeToCloseAtEntry);
    printBuckets("By entry hour (settled)", report.buckets.byEntryHourUtc);

    console.log("\n--- Edge deciles (settled, D1 = lowest edge) ---");
    if (!report.edgeDeciles) {
      console.log("  Need at least 10 settled trades for deciles.");
    } else {
      for (const d of report.edgeDeciles) {
        console.log(
          `  D${d.decile}  edge ${d.edgeMin.toFixed(1)}–${d.edgeMax.toFixed(1)}%  n=${d.count}  win ${pct(d.winRate)}  total ${fmtMoney(d.totalPnl)}`,
        );
      }
    }

    console.log("\n--- By asset prefix (settled) ---");
    for (const r of report.byAssetPrefix) {
      console.log(
        `  ${r.prefix.padEnd(12)} n=${String(r.count).padStart(3)}  win ${pct(r.winRate).padStart(6)}  P&L ${fmtMoney(r.totalPnl)}`,
      );
    }
  }

  console.log("\n--- By strategy (all trades) ---");
  for (const r of report.byStrategy) {
    console.log(
      `  ${r.strategy}: ${r.totalTrades} trades, ${r.settledCount} settled, P&L ${fmtMoney(r.totalPnl)}`,
    );
  }

  if (report.byEntryReason.length > 0) {
    console.log("\n--- By entry reason (settled) ---");
    for (const r of report.byEntryReason) {
      console.log(
        `  ${r.reason.padEnd(50)} n=${String(r.count).padStart(3)}  win ${pct(r.winRate).padStart(6)}  P&L ${fmtMoney(r.totalPnl)}`,
      );
    }
  }

  console.log("\n--- Open / working ---");
  console.log(`  Open + partial: ${report.open.count}`);
  if (report.open.count) {
    console.log(
      `  Notional (totalCost): ${fmtMoney(report.open.totalCost)}  fees: ${fmtMoney(report.open.totalFees)}`,
    );
  }
  if (report.failedCount) console.log(`\n  Failed: ${report.failedCount}`);

  console.log("\n--- Interpretation ---");
  for (const line of report.interpretation) {
    console.log(`  ${line}`);
  }
  console.log("");
}

function buildReport(
  trades: TradeRecord[],
  projectId: string,
  outputPath: string,
): TradeAnalysisReport {
  const byStatus: Record<string, number> = {};
  for (const t of trades) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  }

  const settled = trades.filter((t): t is Settled => t.status === "settled" && t.pnl !== null);
  const open = trades.filter((t) => t.status === "open" || t.status === "partial");
  const failed = trades.filter((t) => t.status === "failed");

  const EDGE_ORDER = ["[0, 5)%", "[5, 10)%", "[10, 15)%", "[15, 20)%", "[20+,)%"];
  const PRICE_ORDER = [
    "[0, 0.55)",
    "[0.55, 0.65)",
    "[0.65, 0.75)",
    "[0.75, 0.82)",
    "[0.82, 0.88)",
    "[0.88, 0.95)",
    "[0.95, 1]",
  ];
  const TTC_ORDER = ["<3m", "3–7m", "7–15m", "15–30m", "30–60m", "60m+", "unknown"];
  const HOUR_ORDER = ["UTC 00–05", "UTC 06–11", "UTC 12–17", "UTC 18–23", "unknown"];

  const edgeMap = bucketBy(settled, (t) => edgeBucket(t.edgePct));
  const byReportedEdgePct = EDGE_ORDER.map((b) =>
    rowFromList(b, settled.filter((t) => edgeBucket(t.edgePct) === b)),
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
    rowFromList(b, settled.filter((t) => ttcBucket(minutesToClose(t)) === b)),
  );
  const byEntryHourUtc = HOUR_ORDER.map((b) =>
    rowFromList(b, settled.filter((t) => hourBlock(hourUtc(t.createdAt)) === b)),
  );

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
      avgLoss: losses.length ? losses.reduce((a, b) => a + b, 0) / losses.length : 0,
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
      const s = list.filter((t) => t.status === "settled" && t.pnl !== null) as Settled[];
      return {
        strategy,
        totalTrades: list.length,
        settledCount: s.length,
        totalPnl: s.reduce((a, t) => a + t.pnl, 0),
      };
    });

  const reasonMap = bucketBy(settled, (t) =>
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
      byEntryHourUtc,
    },
    edgeHighLowNote: settled.length ? edgeHighLowNote(edgeMap) : null,
    edgeDeciles: settled.length ? buildEdgeDeciles(settled) : null,
    byAssetPrefix,
    byStrategy,
    byEntryReason,
    open: {
      count: open.length,
      totalCost: open.reduce((a, t) => a + t.totalCost, 0),
      totalFees: open.reduce((a, t) => a + t.totalFees, 0),
    },
    failedCount: failed.length,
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

  const report = buildReport(trades, projectId, outputPath);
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

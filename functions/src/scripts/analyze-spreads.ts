/**
 * Spread analysis from Firestore: `priceHistory` snapshots + spread-related `buyDeferrals`.
 *
 * Combined spread = impliedYesAsk + impliedNoAsk − 1 (same as momentum strategy).
 *
 * Auth: service-account.json, GOOGLE_APPLICATION_CREDENTIALS, or ADC.
 * Output: functions/reports/spread-analysis.json (override SPREAD_ANALYSIS_OUT)
 * Optional: BUY_DEFERRALS_MAX (default 20000) for deferrals query — see analyze:buy:deferrals
 *
 * Run: cd functions && npm run analyze:spreads
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import type { PriceSnapshot } from "../types";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

interface NumericStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
}

interface BucketRow {
  label: string;
  min: number;
  maxExclusive: number | null;
  count: number;
  pct: number;
}

interface SpreadAnalysisReport {
  generatedAt: string;
  projectId: string;
  outputPath: string;
  queryNotes: {
    priceHistory: string | null;
    buyDeferrals: string | null;
  };
  priceHistory: {
    documentsRead: number;
    snapshotCount: number;
    combinedSpread: NumericStats;
    histogram: BucketRow[];
    /** Mean combined spread per ticker, sorted by mean descending (top 40) */
    byTicker: Array<{
      ticker: string;
      snapshots: number;
      meanSpread: number;
      maxSpread: number;
    }>;
  };
  buyDeferrals: {
    rowsFetched: number;
    spreadSkipsParsed: number;
    /** Where reason matched spread-too-wide pattern */
    atRejectSpread: NumericStats | null;
    histogram: BucketRow[];
    /** Distinct maxSpread values seen in parsed rows (your cap at time of deferral) */
    maxSpreadSettings: Array<{ maxSpread: number; count: number }>;
  };
  interpretation: string[];
}

const SPREAD_BUCKETS: Array<{ label: string; min: number; maxExclusive: number | null }> = [
  { label: "[0, 0.04)", min: 0, maxExclusive: 0.04 },
  { label: "[0.04, 0.06)", min: 0.04, maxExclusive: 0.06 },
  { label: "[0.06, 0.08)", min: 0.06, maxExclusive: 0.08 },
  { label: "[0.08, 0.10)", min: 0.08, maxExclusive: 0.1 },
  { label: "[0.10, 0.15)", min: 0.1, maxExclusive: 0.15 },
  { label: "[0.15, +∞)", min: 0.15, maxExclusive: null },
];

function defaultServiceAccountPath(): string {
  return path.resolve(__dirname, "..", "..", "service-account.json");
}

function defaultReportPath(): string {
  const override = process.env.SPREAD_ANALYSIS_OUT?.trim();
  if (override)
    return path.isAbsolute(override)
      ? override
      : path.resolve(process.cwd(), override);
  return path.resolve(
    __dirname,
    "..",
    "..",
    "reports",
    "spread-analysis.json",
  );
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

function snapshotTimestampMs(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  }
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    if (typeof o.toMillis === "function") {
      const ms = (o.toMillis as () => number)();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof o.seconds === "number") {
      const nanos = typeof o.nanoseconds === "number" ? o.nanoseconds : 0;
      return o.seconds * 1000 + Math.floor(nanos / 1e6);
    }
  }
  return null;
}

function normalizeRow(row: Record<string, unknown>): PriceSnapshot | null {
  const ms = snapshotTimestampMs(row["timestamp"]);
  if (ms === null) return null;
  const bestYesBid = row["bestYesBid"];
  const bestNoBid = row["bestNoBid"];
  const impliedYesAsk = row["impliedYesAsk"];
  const impliedNoAsk = row["impliedNoAsk"];
  if (
    typeof bestYesBid !== "number" ||
    typeof bestNoBid !== "number" ||
    typeof impliedYesAsk !== "number" ||
    typeof impliedNoAsk !== "number"
  ) {
    return null;
  }
  return {
    bestYesBid,
    bestNoBid,
    impliedYesAsk,
    impliedNoAsk,
    timestamp: ms,
  };
}

function combinedSpread(s: PriceSnapshot): number {
  return s.impliedYesAsk + s.impliedNoAsk - 1.0;
}

function loadSnapshotsFromDoc(
  data: admin.firestore.DocumentData,
): PriceSnapshot[] {
  const raw = data.snapshots;
  if (!Array.isArray(raw)) return [];
  const out: PriceSnapshot[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const n = normalizeRow(row as Record<string, unknown>);
    if (n) out.push(n);
  }
  return out;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! * (hi - idx) + sorted[hi]! * (idx - lo);
}

function buildNumericStats(values: number[]): NumericStats | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    count: values.length,
    min: sorted[0]!,
    max: sorted[sorted.length - 1]!,
    mean: sum / values.length,
    p50: percentile(sorted, 50),
    p75: percentile(sorted, 75),
    p90: percentile(sorted, 90),
    p95: percentile(sorted, 95),
  };
}

function histogram(
  values: number[],
  buckets: Array<{ label: string; min: number; maxExclusive: number | null }>,
): BucketRow[] {
  const n = values.length;
  const counts = new Map<string, number>();
  for (const b of buckets) counts.set(b.label, 0);

  for (const v of values) {
    for (const b of buckets) {
      if (b.maxExclusive === null) {
        if (v >= b.min) {
          counts.set(b.label, (counts.get(b.label) ?? 0) + 1);
          break;
        }
      } else if (v >= b.min && v < b.maxExclusive) {
        counts.set(b.label, (counts.get(b.label) ?? 0) + 1);
        break;
      }
    }
  }

  return buckets.map((b) => ({
    label: b.label,
    min: b.min,
    maxExclusive: b.maxExclusive,
    count: counts.get(b.label) ?? 0,
    pct: n > 0 ? (counts.get(b.label) ?? 0) / n : 0,
  }));
}

/** Parse spread and max from `spread too wide (spread=0.18 max=0.06)` style reasons. */
function parseSpreadDeferral(reason: string): { spread: number; maxSpread: number } | null {
  const m = reason.match(/spread=([\d.]+)\s+max=([\d.]+)/i);
  if (!m) return null;
  const spread = parseFloat(m[1]!);
  const maxSpread = parseFloat(m[2]!);
  if (!Number.isFinite(spread) || !Number.isFinite(maxSpread)) return null;
  return { spread, maxSpread };
}

function printReport(r: SpreadAnalysisReport): void {
  console.log("\n=== SPREAD ANALYSIS ===\n");
  console.log(`Project: ${r.projectId}`);
  if (r.queryNotes.priceHistory)
    console.log(`priceHistory: ${r.queryNotes.priceHistory}`);
  if (r.queryNotes.buyDeferrals)
    console.log(`buyDeferrals: ${r.queryNotes.buyDeferrals}`);

  const ph = r.priceHistory;
  console.log("\n--- priceHistory (observed combined spread) ---");
  console.log(
    `  Docs: ${ph.documentsRead}  Snapshots: ${ph.snapshotCount}`,
  );
  if (ph.snapshotCount === 0) {
    console.log("  (no snapshots)");
  } else {
    const s = ph.combinedSpread;
    console.log(
      `  min ${s.min.toFixed(4)}  max ${s.max.toFixed(4)}  mean ${s.mean.toFixed(4)}`,
    );
    console.log(
      `  p50 ${s.p50.toFixed(4)}  p75 ${s.p75.toFixed(4)}  p90 ${s.p90.toFixed(4)}  p95 ${s.p95.toFixed(4)}`,
    );
    console.log("\n  Histogram (snapshots):");
    for (const b of ph.histogram) {
      if (b.count === 0) continue;
      console.log(
        `    ${b.label.padEnd(16)} ${String(b.count).padStart(6)}  ${(b.pct * 100).toFixed(1)}%`,
      );
    }
    console.log("\n  Highest mean spread (tickers, top 10):");
    for (const t of ph.byTicker.slice(0, 10)) {
      console.log(
        `    ${t.meanSpread.toFixed(4)}  max ${t.maxSpread.toFixed(4)}  n=${t.snapshots}  ${t.ticker.slice(0, 55)}`,
      );
    }
  }

  const bd = r.buyDeferrals;
  console.log("\n--- buyDeferrals (spread-too-wide skips) ---");
  console.log(
    `  Rows fetched: ${bd.rowsFetched}  Parsed spread skips: ${bd.spreadSkipsParsed}`,
  );
  if (bd.atRejectSpread) {
    const x = bd.atRejectSpread;
    console.log(
      `  At-reject spread: min ${x.min.toFixed(4)}  max ${x.max.toFixed(4)}  mean ${x.mean.toFixed(4)}`,
    );
    console.log(
      `  p50 ${x.p50.toFixed(4)}  p90 ${x.p90.toFixed(4)}  p95 ${x.p95.toFixed(4)}`,
    );
    console.log("\n  Histogram (at-reject):");
    for (const b of bd.histogram) {
      if (b.count === 0) continue;
      console.log(
        `    ${b.label.padEnd(16)} ${String(b.count).padStart(6)}  ${(b.pct * 100).toFixed(1)}%`,
      );
    }
    if (bd.maxSpreadSettings.length) {
      console.log("\n  maxSpread cap seen in deferrals:");
      for (const m of bd.maxSpreadSettings) {
        console.log(`    ${m.maxSpread.toFixed(4)}  (${m.count} rows)`);
      }
    }
  }

  console.log("\n--- Interpretation ---");
  for (const line of r.interpretation) {
    console.log(`  ${line}`);
  }
  console.log("");
}

async function main(): Promise<void> {
  initAdmin();
  const projectId =
    process.env.GCLOUD_PROJECT ??
    process.env.GOOGLE_CLOUD_PROJECT ??
    DEFAULT_PROJECT;
  const outputPath = defaultReportPath();

  const db = admin.firestore();

  const phSnap = await db.collection("priceHistory").get();
  const allSpreads: number[] = [];
  const byTickerMap = new Map<
    string,
    { sum: number; max: number; n: number }
  >();

  for (const doc of phSnap.docs) {
    const snaps = loadSnapshotsFromDoc(doc.data());
    for (const s of snaps) {
      const sp = combinedSpread(s);
      allSpreads.push(sp);
      const cur = byTickerMap.get(doc.id);
      if (cur) {
        cur.sum += sp;
        cur.max = Math.max(cur.max, sp);
        cur.n++;
      } else {
        byTickerMap.set(doc.id, { sum: sp, max: sp, n: 1 });
      }
    }
  }

  const phStats = buildNumericStats(allSpreads);
  if (!phStats) {
    console.warn(
      "No price history snapshots — run the bot so priceHistory fills, or check Firestore.",
    );
  }

  const byTicker = [...byTickerMap.entries()]
    .map(([ticker, v]) => ({
      ticker,
      snapshots: v.n,
      meanSpread: v.sum / v.n,
      maxSpread: v.max,
    }))
    .sort((a, b) => b.meanSpread - a.meanSpread)
    .slice(0, 40);

  const maxLogsRaw = process.env.BUY_DEFERRALS_MAX;
  const maxDeferrals =
    maxLogsRaw !== undefined && maxLogsRaw !== ""
      ? Math.max(0, parseInt(maxLogsRaw, 10) || 0)
      : 20_000;

  let deferRows: admin.firestore.QueryDocumentSnapshot[] = [];
  let deferNote: string | null = null;
  try {
    let q: admin.firestore.Query = db
      .collection("buyDeferrals")
      .orderBy("createdAt", "desc");
    if (maxDeferrals > 0) {
      q = q.limit(maxDeferrals);
      deferNote = `latest ${maxDeferrals} by createdAt`;
    }
    deferRows = (await q.get()).docs;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("buyDeferrals query failed:", msg);
    deferNote = `failed: ${msg}`;
  }

  const atReject: number[] = [];
  const maxSpreadCounts = new Map<number, number>();

  for (const d of deferRows) {
    const reason = String(d.data().reason ?? "");
    const parsed = parseSpreadDeferral(reason);
    if (!parsed) continue;
    atReject.push(parsed.spread);
    const k = Math.round(parsed.maxSpread * 10000) / 10000;
    maxSpreadCounts.set(k, (maxSpreadCounts.get(k) ?? 0) + 1);
  }

  const deferStats = buildNumericStats(atReject);
  const maxSpreadSettings = [...maxSpreadCounts.entries()]
    .map(([maxSpread, count]) => ({ maxSpread, count }))
    .sort((a, b) => b.count - a.count);

  const interpretation: string[] = [
    "Combined spread uses the same formula as momentum: impliedYesAsk + impliedNoAsk − 1.",
  ];
  if (!phStats) {
    interpretation.push("priceHistory had no snapshots — spread stats from books are empty.");
  }
  if (deferStats && phStats) {
    if (deferStats.mean > phStats.p90) {
      interpretation.push(
        "Mean spread at deferral is above the p90 of stored snapshots — skips often happen in wider-than-typical moments (or cap is tight vs book).",
      );
    }
  }
  if (deferStats && deferStats.p50 > 0.08) {
    interpretation.push(
      "Median at-reject spread is above 0.08 — consider whether MOMENTUM_MAX_SPREAD should move into that band if you want more fills.",
    );
  }
  interpretation.push(
    "Compare histograms: priceHistory = what you sampled; deferrals = rows that failed the spread gate.",
  );

  const emptyPh: NumericStats = {
    count: 0,
    min: 0,
    max: 0,
    mean: 0,
    p50: 0,
    p75: 0,
    p90: 0,
    p95: 0,
  };

  const report: SpreadAnalysisReport = {
    generatedAt: new Date().toISOString(),
    projectId,
    outputPath,
    queryNotes: {
      priceHistory: `all ${phSnap.docs.length} documents`,
      buyDeferrals: deferNote,
    },
    priceHistory: {
      documentsRead: phSnap.docs.length,
      snapshotCount: allSpreads.length,
      combinedSpread: phStats ?? emptyPh,
      histogram: histogram(allSpreads, SPREAD_BUCKETS),
      byTicker,
    },
    buyDeferrals: {
      rowsFetched: deferRows.length,
      spreadSkipsParsed: atReject.length,
      atRejectSpread: deferStats,
      histogram: deferStats
        ? histogram(atReject, SPREAD_BUCKETS)
        : histogram([], SPREAD_BUCKETS),
      maxSpreadSettings,
    },
    interpretation,
  };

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
Auth failed. Use service-account.json in functions/, GOOGLE_APPLICATION_CREDENTIALS, or gcloud auth application-default login.
`);
  }
  console.error(err);
  process.exit(1);
});

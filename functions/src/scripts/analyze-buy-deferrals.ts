/**
 * Fetch buy deferrals from Firestore (`buyDeferrals`), print a summary, write analysis JSON.
 *
 * Auth: GOOGLE_APPLICATION_CREDENTIALS, or functions/service-account.json, or ADC.
 * Output: functions/reports/buy-deferral-analysis.json (override with BUY_DEFERRAL_ANALYSIS_OUT)
 * Optional: BUY_DEFERRALS_MAX (default 50000) — cap query size (latest by createdAt).
 *
 * Run: cd functions && npm run analyze:buy:deferrals
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

interface BuyDeferralRow {
  id: string;
  ticker: string;
  reason: string;
  details: Record<string, unknown> | null;
  createdAt: string | null;
  scanCount: number;
  paperTrade: boolean;
  strategyId: string;
}

interface ReasonCountRow {
  reason: string;
  count: number;
  pctOfTotal: number;
}

interface PrefixCountRow {
  prefix: string;
  count: number;
  pctOfTotal: number;
}

interface TickerCountRow {
  ticker: string;
  count: number;
}

interface BuyDeferralAnalysisReport {
  generatedAt: string;
  projectId: string;
  outputPath: string;
  queryNote: string | null;
  summary: {
    totalDocuments: number;
    paperCount: number;
    liveCount: number;
    uniqueTickers: number;
    uniqueReasons: number;
    timeRange: null | { earliest: string; latest: string };
  };
  byReason: ReasonCountRow[];
  /** First path segment before ":" when present, else full reason — coarse grouping. */
  byReasonFamily: Array<{
    family: string;
    count: number;
    pctOfTotal: number;
  }>;
  byAssetPrefix: PrefixCountRow[];
  topTickers: TickerCountRow[];
  byStrategyId: Array<{ strategyId: string; count: number }>;
  /** Up to 3 samples per top-N reasons (see SAMPLE_REASONS) for debugging. */
  samplesByTopReasons: Array<{
    reason: string;
    samples: Array<{
      ticker: string;
      createdAt: string | null;
      paperTrade: boolean;
      details: Record<string, unknown> | null;
    }>;
  }>;
  interpretation: string[];
}

const SAMPLE_REASONS = 8;
const SAMPLES_PER_REASON = 3;

function defaultServiceAccountPath(): string {
  return path.resolve(__dirname, "..", "..", "service-account.json");
}

function defaultReportPath(): string {
  const override = process.env.BUY_DEFERRAL_ANALYSIS_OUT?.trim();
  if (override)
    return path.isAbsolute(override)
      ? override
      : path.resolve(process.cwd(), override);
  return path.resolve(
    __dirname,
    "..",
    "..",
    "reports",
    "buy-deferral-analysis.json",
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

function num(x: unknown, fallback = 0): number {
  const n = Number(x);
  return Number.isFinite(n) ? n : fallback;
}

function timestampToIso(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (
    typeof v === "object" &&
    v !== null &&
    "toDate" in v &&
    typeof (v as { toDate: () => Date }).toDate === "function"
  ) {
    return (v as admin.firestore.Timestamp).toDate().toISOString();
  }
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  return null;
}

function asDetails(
  data: admin.firestore.DocumentData,
): Record<string, unknown> | null {
  const d = data.details;
  if (d === null || d === undefined) return null;
  if (typeof d === "object" && !Array.isArray(d))
    return d as Record<string, unknown>;
  return null;
}

function asRow(
  id: string,
  data: admin.firestore.DocumentData,
): BuyDeferralRow {
  return {
    id,
    ticker: String(data.ticker ?? ""),
    reason: String(data.reason ?? ""),
    details: asDetails(data),
    createdAt: timestampToIso(data.createdAt),
    scanCount: num(data.scanCount),
    paperTrade: Boolean(data.paperTrade),
    strategyId: String(data.strategyId ?? ""),
  };
}

function assetPrefix(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  const stripped = first.replace(/\d+[Mm]$/, "");
  return stripped || first;
}

function reasonFamily(reason: string): string {
  const idx = reason.indexOf(":");
  if (idx > 0 && idx < reason.length - 1) return reason.slice(0, idx).trim();
  return reason.trim() || "(empty)";
}

function buildReport(rows: BuyDeferralRow[]): BuyDeferralAnalysisReport {
  const n = rows.length;
  let paperCount = 0;
  let liveCount = 0;
  const reasonMap = new Map<string, number>();
  const familyMap = new Map<string, number>();
  const prefixMap = new Map<string, number>();
  const tickerMap = new Map<string, number>();
  const stratMap = new Map<string, number>();
  const times: string[] = [];

  for (const r of rows) {
    if (r.paperTrade) paperCount++;
    else liveCount++;
    const reason = r.reason || "(empty)";
    reasonMap.set(reason, (reasonMap.get(reason) ?? 0) + 1);
    const fam = reasonFamily(reason);
    familyMap.set(fam, (familyMap.get(fam) ?? 0) + 1);
    const ap = assetPrefix(r.ticker);
    prefixMap.set(ap, (prefixMap.get(ap) ?? 0) + 1);
    tickerMap.set(r.ticker, (tickerMap.get(r.ticker) ?? 0) + 1);
    const sid = r.strategyId || "(none)";
    stratMap.set(sid, (stratMap.get(sid) ?? 0) + 1);
    if (r.createdAt) times.push(r.createdAt);
  }

  times.sort();
  const timeRange =
    times.length === 0
      ? null
      : { earliest: times[0]!, latest: times[times.length - 1]! };

  const byReason: ReasonCountRow[] = [...reasonMap.entries()]
    .map(([reason, count]) => ({
      reason,
      count,
      pctOfTotal: n > 0 ? count / n : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const byReasonFamily = [...familyMap.entries()]
    .map(([family, count]) => ({
      family,
      count,
      pctOfTotal: n > 0 ? count / n : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const byAssetPrefix: PrefixCountRow[] = [...prefixMap.entries()]
    .map(([prefix, count]) => ({
      prefix,
      count,
      pctOfTotal: n > 0 ? count / n : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const topTickers: TickerCountRow[] = [...tickerMap.entries()]
    .map(([ticker, count]) => ({ ticker, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 25);

  const byStrategyId = [...stratMap.entries()]
    .map(([strategyId, count]) => ({ strategyId, count }))
    .sort((a, b) => b.count - a.count);

  const topReasonKeys = byReason.slice(0, SAMPLE_REASONS).map((r) => r.reason);
  const samplesByTopReasons: BuyDeferralAnalysisReport["samplesByTopReasons"] =
    [];
  for (const reason of topReasonKeys) {
    const samples = rows
      .filter((r) => r.reason === reason)
      .slice(0, SAMPLES_PER_REASON)
      .map((r) => ({
        ticker: r.ticker,
        createdAt: r.createdAt,
        paperTrade: r.paperTrade,
        details: r.details,
      }));
    samplesByTopReasons.push({ reason, samples });
  }

  const interpretation: string[] = [];
  if (n === 0) {
    interpretation.push(
      "No buy deferral documents — bot may not have run since collection was added, or deferrals failed to persist.",
    );
  } else {
    if (byReason[0]) {
      const top = byReason[0];
      if (top.pctOfTotal >= 0.35) {
        interpretation.push(
          `Dominant skip reason: "${top.reason.slice(0, 120)}${top.reason.length > 120 ? "…" : ""}" (${(top.pctOfTotal * 100).toFixed(1)}% of rows) — tune filters or thresholds tied to this path first.`,
        );
      }
    }
    if (paperCount > 0 && liveCount > 0) {
      interpretation.push(
        `Mix: ${paperCount} paper vs ${liveCount} live deferrals — compare configs if behavior should differ.`,
      );
    }
    if (byAssetPrefix[0] && byAssetPrefix[0].pctOfTotal >= 0.4) {
      interpretation.push(
        `Asset prefix "${byAssetPrefix[0].prefix}" accounts for ${(byAssetPrefix[0].pctOfTotal * 100).toFixed(0)}% of deferrals — check market-specific rules and liquidity for that family.`,
      );
    }
    interpretation.push(
      "Use `byReason` and `samplesByTopReasons` in the JSON to map each skip to config knobs (edge, ATR, window, Polymarket, etc.).",
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    projectId:
      process.env.GCLOUD_PROJECT ??
      process.env.GOOGLE_CLOUD_PROJECT ??
      DEFAULT_PROJECT,
    outputPath: defaultReportPath(),
    queryNote: null,
    summary: {
      totalDocuments: n,
      paperCount,
      liveCount,
      uniqueTickers: tickerMap.size,
      uniqueReasons: reasonMap.size,
      timeRange,
    },
    byReason,
    byReasonFamily,
    byAssetPrefix,
    topTickers,
    byStrategyId,
    samplesByTopReasons,
    interpretation,
  };
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function printReport(report: BuyDeferralAnalysisReport): void {
  console.log("\n=== KALSHI TRADER — BUY DEFERRAL ANALYSIS ===\n");
  console.log(`Project: ${report.projectId}`);
  console.log(
    `Documents: ${report.summary.totalDocuments}${report.queryNote ? ` (${report.queryNote})` : ""}`,
  );
  if (report.summary.timeRange) {
    console.log(
      `Time range (fetched): ${report.summary.timeRange.earliest} → ${report.summary.timeRange.latest}`,
    );
  }
  console.log(
    `Unique tickers: ${report.summary.uniqueTickers}  |  unique reasons: ${report.summary.uniqueReasons}`,
  );
  console.log(
    `Paper / live: ${report.summary.paperCount} / ${report.summary.liveCount}\n`,
  );

  console.log("--- By reason (top 25) ---");
  for (const r of report.byReason.slice(0, 25)) {
    console.log(
      `  ${String(r.count).padStart(6)}  ${pct(r.pctOfTotal).padStart(7)}  ${r.reason.slice(0, 100)}${r.reason.length > 100 ? "…" : ""}`,
    );
  }

  console.log("\n--- By reason family (prefix before first ':') ---");
  for (const r of report.byReasonFamily.slice(0, 20)) {
    console.log(
      `  ${String(r.count).padStart(6)}  ${pct(r.pctOfTotal).padStart(7)}  ${r.family.slice(0, 80)}`,
    );
  }

  console.log("\n--- By asset prefix ---");
  for (const r of report.byAssetPrefix.slice(0, 20)) {
    console.log(
      `  ${String(r.count).padStart(6)}  ${pct(r.pctOfTotal).padStart(7)}  ${r.prefix}`,
    );
  }

  console.log("\n--- Tickers with most deferrals (top 15) ---");
  for (const r of report.topTickers.slice(0, 15)) {
    console.log(`  ${String(r.count).padStart(6)}  ${r.ticker.slice(0, 70)}`);
  }

  if (report.byStrategyId.length > 0) {
    console.log("\n--- By strategyId ---");
    for (const r of report.byStrategyId) {
      console.log(`  ${r.strategyId}: ${r.count}`);
    }
  }

  console.log("\n--- Interpretation ---");
  for (const line of report.interpretation) {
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

  const maxRaw = process.env.BUY_DEFERRALS_MAX;
  const maxDocs =
    maxRaw !== undefined && maxRaw !== ""
      ? Math.max(0, parseInt(maxRaw, 10) || 0)
      : 50_000;

  const db = admin.firestore();
  let rows: BuyDeferralRow[] = [];
  let queryNote: string | null = null;

  try {
    let q: admin.firestore.Query = db
      .collection("buyDeferrals")
      .orderBy("createdAt", "desc");
    if (maxDocs > 0) {
      q = q.limit(maxDocs);
      queryNote = `latest ${maxDocs} by createdAt`;
    }
    const snap = await q.get();
    rows = snap.docs.map((d) => asRow(d.id, d.data()));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("buyDeferrals query failed:", msg);
    throw err;
  }

  const report = buildReport(rows);
  report.projectId = projectId;
  report.outputPath = outputPath;
  report.queryNote = queryNote;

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
  if (msg.includes("index")) {
    console.error(`
If Firestore asks for a composite index, create an index on buyDeferrals
for collection group query — single-field orderBy('createdAt') should work;
if not, check Firebase console for the suggested index link in the error.
`);
  }
  console.error(err);
  process.exit(1);
});

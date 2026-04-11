/**
 * Infer *structural* quote changes from Firestore `priceHistory` (top-of-book only).
 * We cannot identify market makers — only guess what kind of update happened between scans
 * (spread tighten/widen, YES mid drift, combined patterns).
 *
 * Auth: same as other analyze scripts (service-account.json, GOOGLE_APPLICATION_CREDENTIALS, ADC).
 * Output: functions/reports/mm-inference.json (override MM_INFERENCE_OUT)
 *
 * Run: cd functions && npm run analyze:mm-changes
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import type { PriceSnapshot } from "../types";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

/** Ignore sub-cent noise when classifying direction (probability space 0–1). */
const EPS_PRICE = 0.004;
const EPS_SPREAD = 0.003;

type Tri = "up" | "down" | "flat";
type SpreadTri = "widen" | "tighten" | "stable";

interface Transition {
  ticker: string;
  fromTs: number;
  toTs: number;
  dtMs: number;
  spreadBefore: number;
  spreadAfter: number;
  dSpread: number;
  yesMidBefore: number;
  yesMidAfter: number;
  dYesMid: number;
  spreadMove: SpreadTri;
  yesMidMove: Tri;
  /** Heuristic label for aggregation */
  patternKey: string;
  /** Human-readable guess — not ground truth */
  guess: string;
}

interface MmInferenceReport {
  generatedAt: string;
  projectId: string;
  outputPath: string;
  queryNote: string | null;
  limitations: string[];
  summary: {
    priceHistoryDocuments: number;
    transitionsAnalyzed: number;
    tickersWithTransitions: number;
  };
  byPattern: Array<{ pattern: string; count: number; pct: number; typicalGuess: string }>;
  spreadDeltaStats: {
    min: number;
    max: number;
    mean: number;
    median: number;
  };
  /** Top tickers by transition count (most "active" books in sample) */
  mostActiveTickers: Array<{ ticker: string; transitions: number }>;
  samples: Transition[];
  interpretation: string[];
}

function defaultServiceAccountPath(): string {
  return path.resolve(__dirname, "..", "..", "service-account.json");
}

function defaultReportPath(): string {
  const override = process.env.MM_INFERENCE_OUT?.trim();
  if (override)
    return path.isAbsolute(override)
      ? override
      : path.resolve(process.cwd(), override);
  return path.resolve(
    __dirname,
    "..",
    "..",
    "reports",
    "mm-inference.json",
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
  out.sort((a, b) => a.timestamp - b.timestamp);
  return out;
}

function combinedSpread(s: PriceSnapshot): number {
  return s.impliedYesAsk + s.impliedNoAsk - 1.0;
}

function yesMid(s: PriceSnapshot): number {
  return (s.bestYesBid + s.impliedYesAsk) / 2;
}

function triDelta(d: number, eps: number): Tri {
  if (d > eps) return "up";
  if (d < -eps) return "down";
  return "flat";
}

function spreadTri(dSpread: number): SpreadTri {
  if (dSpread > EPS_SPREAD) return "widen";
  if (dSpread < -EPS_SPREAD) return "tighten";
  return "stable";
}

function guessFromPattern(
  sm: SpreadTri,
  ym: Tri,
  dSpread: number,
  dYesMid: number,
): string {
  if (sm === "widen" && ym === "flat") {
    return "Book widened with little YES mid move — often less liquidity or wider protection on one/both sides.";
  }
  if (sm === "tighten" && ym === "flat") {
    return "Spread tightened, mid flat — tighter quotes (competition or inventory rebalance) without shifting fair value.";
  }
  if (sm === "stable" && ym !== "flat") {
    return "Mid moved with stable combined spread — repricing along the curve while top-of-book width stayed similar.";
  }
  if (sm === "widen" && ym === "up") {
    return "Wider book while YES mid rose — could be lift in YES demand with less aggressive asks, or asymmetric quote pull.";
  }
  if (sm === "widen" && ym === "down") {
    return "Wider book while YES mid fell — softer YES / stronger NO side, with liquidity pulling back.";
  }
  if (sm === "tighten" && ym === "up") {
    return "Tighter book into higher YES mid — conviction lift with improving top-of-book (watch for chase risk).";
  }
  if (sm === "tighten" && ym === "down") {
    return "Tighter book into lower YES mid — selling pressure but quotes stepping in (mean reversion vs trend depends on context).";
  }
  return `Small move (dSpread ${dSpread.toFixed(4)}, dYesMid ${dYesMid.toFixed(4)}) — noise or sub-tick activity between scans.`;
}

function buildTransition(ticker: string, a: PriceSnapshot, b: PriceSnapshot): Transition {
  const spreadBefore = combinedSpread(a);
  const spreadAfter = combinedSpread(b);
  const dSpread = spreadAfter - spreadBefore;
  const yb = yesMid(a);
  const ya = yesMid(b);
  const dYesMid = ya - yb;
  const spreadMove = spreadTri(dSpread);
  const yesMidMove = triDelta(dYesMid, EPS_PRICE);
  const patternKey = `${spreadMove}+yesMid_${yesMidMove}`;
  return {
    ticker,
    fromTs: a.timestamp,
    toTs: b.timestamp,
    dtMs: b.timestamp - a.timestamp,
    spreadBefore,
    spreadAfter,
    dSpread,
    yesMidBefore: yb,
    yesMidAfter: ya,
    dYesMid,
    spreadMove,
    yesMidMove,
    patternKey,
    guess: guessFromPattern(spreadMove, yesMidMove, dSpread, dYesMid),
  };
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function buildReport(
  transitions: Transition[],
  docCount: number,
  queryNote: string | null,
  projectId: string,
  outputPath: string,
): MmInferenceReport {
  const n = transitions.length;
  const patternMap = new Map<string, { count: number; guess: string }>();
  for (const t of transitions) {
    const cur = patternMap.get(t.patternKey);
    if (cur) cur.count++;
    else patternMap.set(t.patternKey, { count: 1, guess: t.guess });
  }
  const byPattern = [...patternMap.entries()]
    .map(([pattern, { count, guess }]) => ({
      pattern,
      count,
      pct: n > 0 ? count / n : 0,
      typicalGuess: guess,
    }))
    .sort((a, b) => b.count - a.count);

  const dSpreads = transitions.map((t) => t.dSpread);
  const tickers = new Map<string, number>();
  for (const t of transitions) {
    tickers.set(t.ticker, (tickers.get(t.ticker) ?? 0) + 1);
  }
  const mostActiveTickers = [...tickers.entries()]
    .map(([ticker, transitions]) => ({ ticker, transitions }))
    .sort((a, b) => b.transitions - a.transitions)
    .slice(0, 30);

  const interpretation: string[] = [
    "Patterns are from consecutive bot snapshots (scan interval), not tick-by-tick — fast MM updates can look like one big jump.",
  ];
  if (n === 0) {
    interpretation.push(
      "No transitions: need at least 2 snapshots per ticker in priceHistory (run the bot on active markets).",
    );
  } else {
    const top = byPattern[0];
    if (top) {
      interpretation.push(
        `Most common pattern: "${top.pattern}" (${(top.pct * 100).toFixed(1)}% of steps) — ${top.typicalGuess}`,
      );
    }
    const widenShare =
      transitions.filter((t) => t.spreadMove === "widen").length / n;
    if (widenShare > 0.45) {
      interpretation.push(
        `Spread widened in ${(widenShare * 100).toFixed(0)}% of steps — books often loose vs your maxSpread gate; aligns with deferral analysis.`,
      );
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    projectId,
    outputPath,
    queryNote,
    limitations: [
      "No counterparty identity: 'market maker' here means inferred quote dynamics, not Kalshi participant IDs.",
      "Only top-of-book prices are stored (bestYesBid/bestNoBid and implied asks) — size/queue depth changes are invisible.",
      "At most ~20 snapshots per ticker and pruning to Eastern day — history is short.",
      "Scan interval sets the minimum time resolution; sub-interval noise is aliased.",
    ],
    summary: {
      priceHistoryDocuments: docCount,
      transitionsAnalyzed: n,
      tickersWithTransitions: tickers.size,
    },
    byPattern,
    spreadDeltaStats: {
      min: dSpreads.length ? Math.min(...dSpreads) : 0,
      max: dSpreads.length ? Math.max(...dSpreads) : 0,
      mean: dSpreads.length
        ? dSpreads.reduce((a, b) => a + b, 0) / dSpreads.length
        : 0,
      median: median(dSpreads),
    },
    mostActiveTickers,
    samples: transitions.slice(0, 40),
    interpretation,
  };
}

function printReport(r: MmInferenceReport): void {
  console.log("\n=== QUOTE CHANGE INFERENCE (priceHistory) ===\n");
  console.log(`Project: ${r.projectId}`);
  console.log(
    `Documents: ${r.summary.priceHistoryDocuments}${r.queryNote ? ` (${r.queryNote})` : ""}`,
  );
  console.log(
    `Transitions: ${r.summary.transitionsAnalyzed} across ${r.summary.tickersWithTransitions} tickers\n`,
  );

  console.log("--- Limitations ---");
  for (const line of r.limitations) {
    console.log(`  • ${line}`);
  }

  console.log("\n--- Spread delta (combined YES+NO) per step ---");
  const s = r.spreadDeltaStats;
  console.log(
    `  min ${s.min.toFixed(4)}  max ${s.max.toFixed(4)}  mean ${s.mean.toFixed(4)}  median ${s.median.toFixed(4)}`,
  );

  console.log("\n--- By pattern (spread move + YES mid move) ---");
  for (const row of r.byPattern.slice(0, 15)) {
    console.log(
      `  ${String(row.count).padStart(5)}  ${(row.pct * 100).toFixed(1).padStart(5)}%  ${row.pattern}`,
    );
    console.log(`         → ${row.typicalGuess}`);
  }

  console.log("\n--- Most active tickers (most transitions in sample) ---");
  for (const x of r.mostActiveTickers.slice(0, 10)) {
    console.log(`  ${String(x.transitions).padStart(4)}  ${x.ticker}`);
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

  const maxDocsRaw = process.env.MM_INFERENCE_MAX_DOCS;
  const maxDocs =
    maxDocsRaw !== undefined && maxDocsRaw !== ""
      ? Math.max(0, parseInt(maxDocsRaw, 10) || 0)
      : 0;

  const db = admin.firestore();
  let q: admin.firestore.Query = db.collection("priceHistory");
  let queryNote: string | null = null;
  if (maxDocs > 0) {
    q = q.limit(maxDocs);
    queryNote = `capped to ${maxDocs} documents (arbitrary order — prefer full scan)`;
  }

  const snap = await q.get();
  const transitions: Transition[] = [];

  for (const doc of snap.docs) {
    const ticker = doc.id;
    const snaps = loadSnapshotsFromDoc(doc.data());
    if (snaps.length < 2) continue;
    for (let i = 0; i < snaps.length - 1; i++) {
      transitions.push(buildTransition(ticker, snaps[i]!, snaps[i + 1]!));
    }
  }

  const report = buildReport(
    transitions,
    snap.docs.length,
    queryNote,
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
Auth failed. Use service-account.json in functions/, GOOGLE_APPLICATION_CREDENTIALS, or gcloud auth application-default login.
`);
  }
  console.error(err);
  process.exit(1);
});

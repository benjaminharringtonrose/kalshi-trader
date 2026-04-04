/**
 * Fetch trades from Firestore and print a summary report.
 *
 * Auth (first match wins):
 *   1. GOOGLE_APPLICATION_CREDENTIALS env (path to JSON key)
 *   2. functions/service-account.json next to package.json (this repo layout)
 *   3. gcloud application-default credentials
 *
 * Project: from key JSON `project_id`, or GCLOUD_PROJECT / GOOGLE_CLOUD_PROJECT / default.
 *
 * Run: cd functions && npm run analyze-trades
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import type { TradeRecord } from "../types";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

type Settled = TradeRecord & { pnl: number };

function defaultServiceAccountPath(): string {
  return path.resolve(__dirname, "..", "..", "service-account.json");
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

function fmtMoney(n: number): string {
  return n >= 0 ? `$${n.toFixed(2)}` : `-$${Math.abs(n).toFixed(2)}`;
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

/** Best-effort entry price for the dominant leg (directional or blended if both). */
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

/** e.g. KXSOL15M-26APR... → KXSOL */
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

function summarizeLine(label: string, list: Settled[]): void {
  if (list.length === 0) return;
  const wins = list.filter((t) => t.pnl > 0).length;
  const pnl = list.reduce((a, t) => a + t.pnl, 0);
  const avgPnl = pnl / list.length;
  const avgEdge = list.reduce((a, t) => a + t.edgePct, 0) / list.length;
  const wr = wins / list.length;
  console.log(
    `  ${label.padEnd(22)} n=${String(list.length).padStart(3)}  win ${pct(wr).padStart(6)}  total ${fmtMoney(pnl).padStart(10)}  avg ${fmtMoney(avgPnl).padStart(9)}  avgEdge ${avgEdge.toFixed(1)}%`,
  );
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

type BucketKind = "edge" | "entry" | "ttc" | "hour";

function printBucketSection(
  title: string,
  list: Settled[],
  order: string[],
  kind: BucketKind,
): void {
  console.log(`\n--- ${title} ---`);
  for (const key of order) {
    const sub = list.filter((t) => {
      if (kind === "edge") return edgeBucket(t.edgePct) === key;
      if (kind === "entry") {
        const p = effectiveEntryPrice(t);
        return p !== null && priceBucket(p) === key;
      }
      if (kind === "ttc") return ttcBucket(minutesToClose(t)) === key;
      return hourBlock(hourUtc(t.createdAt)) === key;
    });
    summarizeLine(key, sub);
  }
  if (kind === "entry") {
    const unmatched = list.filter((t) => effectiveEntryPrice(t) === null);
    if (unmatched.length) summarizeLine("no entry price", unmatched);
  }
}

function edgeDeciles(list: Settled[]): void {
  console.log("\n--- Edge deciles (settled, D1 = lowest edge) ---");
  if (list.length < 10) {
    console.log("  Need at least 10 settled trades for deciles.");
    return;
  }
  const sorted = [...list].sort((a, b) => a.edgePct - b.edgePct);
  const n = sorted.length;
  for (let d = 0; d < 10; d++) {
    const start = Math.floor((d * n) / 10);
    const end = Math.floor(((d + 1) * n) / 10);
    const chunk = sorted.slice(start, end);
    if (chunk.length === 0) continue;
    const edges = chunk.map((t) => t.edgePct);
    const eMin = Math.min(...edges);
    const eMax = Math.max(...edges);
    const wins = chunk.filter((t) => t.pnl > 0).length;
    const pnl = chunk.reduce((a, t) => a + t.pnl, 0);
    console.log(
      `  D${d + 1}  edge ${eMin.toFixed(1)}–${eMax.toFixed(1)}%  n=${chunk.length}  win ${pct(wins / chunk.length)}  total ${fmtMoney(pnl)}`,
    );
  }
}

function printAssetPrefixes(list: Settled[]): void {
  console.log("\n--- By asset prefix (settled) ---");
  const m = bucketBy(list, (t) => assetPrefix(t.ticker));
  const rows = [...m.entries()]
    .filter(([, arr]) => arr.length > 0)
    .map(([prefix, arr]) => ({
      prefix,
      n: arr.length,
      pnl: arr.reduce((a, t) => a + t.pnl, 0),
      wr: arr.filter((t) => t.pnl > 0).length / arr.length,
    }))
    .sort((a, b) => a.pnl - b.pnl);
  for (const r of rows) {
    console.log(
      `  ${r.prefix.padEnd(12)} n=${String(r.n).padStart(3)}  win ${pct(r.wr).padStart(6)}  P&L ${fmtMoney(r.pnl)}`,
    );
  }
}

function interpretBuckets(edgeLists: Map<string, Settled[]>): void {
  const hiKeys = ["[15, 20)%", "[20+,)%"] as const;
  const loKeys = ["[0, 5)%", "[5, 10)%"] as const;
  let hiPnl = 0;
  let hiN = 0;
  let loPnl = 0;
  let loN = 0;
  for (const k of hiKeys) {
    const arr = edgeLists.get(k);
    if (arr) {
      hiN += arr.length;
      hiPnl += arr.reduce((a, t) => a + t.pnl, 0);
    }
  }
  for (const k of loKeys) {
    const arr = edgeLists.get(k);
    if (arr) {
      loN += arr.length;
      loPnl += arr.reduce((a, t) => a + t.pnl, 0);
    }
  }
  if (hiN >= 5 && loN >= 5 && hiPnl < loPnl) {
    console.log(
      "\n  Note: High edge buckets (15%+) underperform low buckets (0–10%) on total P&L — reported edge may not predict settlement.",
    );
  }
}

async function main(): Promise<void> {
  initAdmin();
  const db = admin.firestore();
  const snap = await db.collection("trades").orderBy("createdAt", "desc").get();

  const trades: TradeRecord[] = snap.docs.map((d) => asTrade(d.id, d.data()));

  console.log("\n=== KALSHI TRADER — TRADE ANALYSIS ===\n");
  console.log(`Project: ${process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT ?? DEFAULT_PROJECT}`);
  console.log(`Documents: ${trades.length}\n`);

  if (trades.length === 0) {
    console.log("No trades in collection `trades`.");
    process.exit(0);
  }

  const byStatus = new Map<string, number>();
  for (const t of trades) {
    byStatus.set(t.status, (byStatus.get(t.status) ?? 0) + 1);
  }
  console.log("--- By status ---");
  for (const [k, v] of [...byStatus.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k}: ${v}`);
  }

  const settled = trades.filter((t): t is Settled => t.status === "settled" && t.pnl !== null);
  const open = trades.filter((t) => t.status === "open" || t.status === "partial");
  const failed = trades.filter((t) => t.status === "failed");

  console.log("\n--- Settled performance ---");
  if (settled.length === 0) {
    console.log("  No settled trades with P&L.");
  } else {
    const pnls = settled.map((t) => t.pnl);
    const wins = pnls.filter((p) => p > 0);
    const losses = pnls.filter((p) => p < 0);
    const breakeven = pnls.filter((p) => p === 0);
    const totalPnl = pnls.reduce((a, b) => a + b, 0);
    const totalFees = settled.reduce((a, t) => a + t.totalFees, 0);
    const totalCost = settled.reduce((a, t) => a + t.totalCost, 0);
    const avgEdge = settled.reduce((a, t) => a + t.edgePct, 0) / settled.length;

    console.log(`  Count: ${settled.length}`);
    console.log(`  Wins / losses / flat: ${wins.length} / ${losses.length} / ${breakeven.length}`);
    console.log(`  Win rate: ${pct(wins.length / settled.length)}`);
    console.log(`  Total P&L: ${fmtMoney(totalPnl)}`);
    console.log(`  Avg P&L / trade: ${fmtMoney(totalPnl / settled.length)}`);
    console.log(`  Total fees (settled): ${fmtMoney(totalFees)}`);
    console.log(`  Fees ÷ gross cost (settled): ${pct(totalCost > 0 ? totalFees / totalCost : 0)}`);
    console.log(`  Avg entry edge % (reported): ${avgEdge.toFixed(2)}%`);

    const avgWin = wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length : 0;
    const avgLoss = losses.length ? losses.reduce((a, b) => a + b, 0) / losses.length : 0;
    console.log(`  Avg win: ${fmtMoney(avgWin)}  |  Avg loss: ${fmtMoney(avgLoss)}`);

    const winEdges = settled.filter((t) => t.pnl > 0).map((t) => t.edgePct);
    const lossEdges = settled.filter((t) => t.pnl < 0).map((t) => t.edgePct);
    if (winEdges.length) {
      console.log(
        `  Avg edge % (winners only): ${(winEdges.reduce((a, b) => a + b, 0) / winEdges.length).toFixed(2)}%`,
      );
    }
    if (lossEdges.length) {
      console.log(
        `  Avg edge % (losers only): ${(lossEdges.reduce((a, b) => a + b, 0) / lossEdges.length).toFixed(2)}%`,
      );
    }

    const sortedByPnl = [...settled].sort((a, b) => a.pnl - b.pnl);
    const worst = sortedByPnl.slice(0, 5);
    const best = sortedByPnl.slice(-5).reverse();
    console.log("\n  Worst 5 (settled):");
    for (const t of worst) {
      const ep = effectiveEntryPrice(t);
      const epStr = ep !== null ? ` entry~${ep.toFixed(2)}` : "";
      console.log(
        `    ${fmtMoney(t.pnl)}  edge ${t.edgePct.toFixed(1)}%${epStr}  fee ${fmtMoney(t.totalFees)}  ${t.ticker.slice(0, 40)}`,
      );
    }
    console.log("\n  Best 5 (settled):");
    for (const t of best) {
      const ep = effectiveEntryPrice(t);
      const epStr = ep !== null ? ` entry~${ep.toFixed(2)}` : "";
      console.log(
        `    ${fmtMoney(t.pnl)}  edge ${t.edgePct.toFixed(1)}%${epStr}  fee ${fmtMoney(t.totalFees)}  ${t.ticker.slice(0, 40)}`,
      );
    }

    const EDGE_ORDER = [
      "[0, 5)%",
      "[5, 10)%",
      "[10, 15)%",
      "[15, 20)%",
      "[20+,)%",
    ];
    const edgeMap = bucketBy(settled, (t) => edgeBucket(t.edgePct));
    printBucketSection("By reported edge % (settled)", settled, EDGE_ORDER, "edge");
    interpretBuckets(edgeMap);

    const PRICE_ORDER = [
      "[0, 0.55)",
      "[0.55, 0.65)",
      "[0.65, 0.75)",
      "[0.75, 0.82)",
      "[0.82, 0.88)",
      "[0.88, 0.95)",
      "[0.95, 1]",
    ];
    printBucketSection("By effective entry price (settled)", settled, PRICE_ORDER, "entry");

    const TTC_ORDER = ["<3m", "3–7m", "7–15m", "15–30m", "30–60m", "60m+", "unknown"];
    printBucketSection("By time to market close at entry (settled)", settled, TTC_ORDER, "ttc");

    const HOUR_ORDER = ["UTC 00–05", "UTC 06–11", "UTC 12–17", "UTC 18–23", "unknown"];
    printBucketSection("By entry hour (settled)", settled, HOUR_ORDER, "hour");

    edgeDeciles(settled);
    printAssetPrefixes(settled);
  }

  console.log("\n--- By strategy (all trades) ---");
  const byStrat = new Map<string, TradeRecord[]>();
  for (const t of trades) {
    const k = t.strategy ?? "(none)";
    if (!byStrat.has(k)) byStrat.set(k, []);
    byStrat.get(k)!.push(t);
  }
  for (const [strat, list] of [...byStrat.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const s = list.filter((t) => t.status === "settled" && t.pnl !== null) as Settled[];
    const pnlSum = s.reduce((a, t) => a + t.pnl, 0);
    console.log(`  ${strat}: ${list.length} trades, ${s.length} settled, P&L ${fmtMoney(pnlSum)}`);
  }

  console.log("\n--- Open / working ---");
  console.log(`  Open + partial: ${open.length}`);
  if (open.length) {
    const openCost = open.reduce((a, t) => a + t.totalCost, 0);
    const openFees = open.reduce((a, t) => a + t.totalFees, 0);
    console.log(`  Notional (totalCost): ${fmtMoney(openCost)}  fees: ${fmtMoney(openFees)}`);
  }
  if (failed.length) {
    console.log(`\n  Failed: ${failed.length}`);
  }

  console.log("\n--- Interpretation ---");
  if (settled.length >= 3) {
    const feeRatio =
      settled.reduce((a, t) => a + t.totalCost, 0) > 0
        ? settled.reduce((a, t) => a + t.totalFees, 0) /
          settled.reduce((a, t) => a + t.totalCost, 0)
        : 0;
    console.log(
      `  Fees are ~${(feeRatio * 100).toFixed(2)}% of entry cost; expectancy must clear that plus adverse selection.`,
    );
    const wr = settled.filter((t) => t.pnl > 0).length / settled.length;
    if (wr < 0.45) {
      console.log("  Win rate under 45% — review entry filters (edge, max ask, always-favorite off).");
    }
    console.log(
      "  Use buckets above to pause or tighten rules for the worst segments (prefix, hour, entry price, TTC).",
    );
  }
  console.log("");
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

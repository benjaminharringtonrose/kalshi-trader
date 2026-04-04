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

function defaultServiceAccountPath(): string {
  // Compiled to lib/scripts/*.js → repo key is ../../service-account.json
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

  const settled = trades.filter((t) => t.status === "settled" && t.pnl !== null);
  const open = trades.filter((t) => t.status === "open" || t.status === "partial");
  const failed = trades.filter((t) => t.status === "failed");

  console.log("\n--- Settled performance ---");
  if (settled.length === 0) {
    console.log("  No settled trades with P&L.");
  } else {
    const pnls = settled.map((t) => t.pnl!);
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

    const winEdges = settled.filter((t) => (t.pnl ?? 0) > 0).map((t) => t.edgePct);
    const lossEdges = settled.filter((t) => (t.pnl ?? 0) < 0).map((t) => t.edgePct);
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

    const sortedByPnl = [...settled].sort((a, b) => (a.pnl ?? 0) - (b.pnl ?? 0));
    const worst = sortedByPnl.slice(0, 5);
    const best = sortedByPnl.slice(-5).reverse();
    console.log("\n  Worst 5 (settled):");
    for (const t of worst) {
      console.log(
        `    ${fmtMoney(t.pnl!)}  edge ${t.edgePct.toFixed(1)}%  fee ${fmtMoney(t.totalFees)}  ${t.ticker.slice(0, 40)}`,
      );
    }
    console.log("\n  Best 5 (settled):");
    for (const t of best) {
      console.log(
        `    ${fmtMoney(t.pnl!)}  edge ${t.edgePct.toFixed(1)}%  fee ${fmtMoney(t.totalFees)}  ${t.ticker.slice(0, 40)}`,
      );
    }
  }

  console.log("\n--- By strategy (all trades) ---");
  const byStrat = new Map<string, TradeRecord[]>();
  for (const t of trades) {
    const k = t.strategy ?? "(none)";
    if (!byStrat.has(k)) byStrat.set(k, []);
    byStrat.get(k)!.push(t);
  }
  for (const [strat, list] of [...byStrat.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const s = list.filter((t) => t.status === "settled" && t.pnl !== null);
    const pnlSum = s.reduce((a, t) => a + (t.pnl ?? 0), 0);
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
    const wr = settled.filter((t) => (t.pnl ?? 0) > 0).length / settled.length;
    if (wr < 0.45) {
      console.log("  Win rate under 45% — review entry filters (edge, max ask, always-favorite off).");
    }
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

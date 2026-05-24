/**
 * Aggregate settled losses from Firestore and flag duplicates / bad P&L.
 *
 * Firestore auth: GOOGLE_APPLICATION_CREDENTIALS, functions/service-account.json, or ADC.
 *
 * Optional Kalshi (settlements + fills + market results for mismatch checks):
 * - KALSHI_API_KEY
 * - KALSHI_PRIVATE_KEY_PEM
 * - KALSHI_BASE_URL (optional)
 * - KALSHI_SUBACCOUNT (optional)
 *
 * Output: functions/reports/loss-analysis.json (override with LOSS_ANALYSIS_OUT)
 *
 * Run:
 *   cd functions && npm run analyze:losses
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import {
  Configuration,
  PortfolioApi,
  type Fill,
} from "kalshi-typescript";
import type { TradeRecord } from "../types";
import { analyzeLosses, type LossAnalysisReport } from "../services/loss-analyzer";
import {
  fetchAllSettlementPnlByTicker,
  minSettlementTsFromTrades,
} from "../services/kalshi-settlement-pnl";
import { getMarketLiveOrHistorical, marketHasBinaryOutcome } from "../services/kalshi-market-lookup";

const DEFAULT_PROJECT = "kalshi-trader-1476b";
const DEFAULT_BASE_URL = "https://api.elections.kalshi.com/trade-api/v2";
const PAGE_LIMIT = 100;

function requireEnv(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}

function optionalEnv(key: string, fallback: string): string {
  const value = process.env[key]?.trim();
  return value || fallback;
}

function optionalNum(key: string): number | undefined {
  const raw = process.env[key]?.trim();
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return undefined;
  return parsed;
}

function outputPath(): string {
  const override = process.env["LOSS_ANALYSIS_OUT"]?.trim();
  if (!override) {
    return path.resolve(process.cwd(), "reports", "loss-analysis.json");
  }
  return path.isAbsolute(override)
    ? override
    : path.resolve(process.cwd(), override);
}

function initAdmin(): string {
  if (admin.apps.length) {
    return admin.app().options.projectId ?? DEFAULT_PROJECT;
  }

  const credsFromEnv = process.env["GOOGLE_APPLICATION_CREDENTIALS"];
  if (credsFromEnv) {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: process.env["GCLOUD_PROJECT"] ?? DEFAULT_PROJECT,
    });
    return admin.app().options.projectId ?? DEFAULT_PROJECT;
  }

  const localKeyPath = path.resolve(process.cwd(), "service-account.json");
  if (fs.existsSync(localKeyPath)) {
    admin.initializeApp({
      credential: admin.credential.cert(localKeyPath),
    });
    return admin.app().options.projectId ?? DEFAULT_PROJECT;
  }

  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
    projectId: process.env["GCLOUD_PROJECT"] ?? DEFAULT_PROJECT,
  });
  return admin.app().options.projectId ?? DEFAULT_PROJECT;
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
    paperTrade:
      typeof data.paperTrade === "boolean" ? data.paperTrade : undefined,
    external: typeof data.external === "boolean" ? data.external : undefined,
  };
}

function kalshiConfigured(): boolean {
  return Boolean(
    process.env["KALSHI_API_KEY"]?.trim() &&
      process.env["KALSHI_PRIVATE_KEY_PEM"]?.trim(),
  );
}

function buildKalshiClients(): PortfolioApi {
  const configuration = new Configuration({
    apiKey: requireEnv("KALSHI_API_KEY"),
    privateKeyPem: requireEnv("KALSHI_PRIVATE_KEY_PEM"),
    basePath: optionalEnv("KALSHI_BASE_URL", DEFAULT_BASE_URL),
  });
  return new PortfolioApi(configuration);
}

async function fetchAllFills(
  api: PortfolioApi,
  subaccount?: number,
): Promise<Fill[]> {
  const fills: Fill[] = [];
  let cursor: string | undefined;
  for (;;) {
    const response = await api.getFills(
      undefined,
      undefined,
      undefined,
      undefined,
      PAGE_LIMIT,
      cursor,
      subaccount,
    );
    fills.push(...(response.data.fills ?? []));
    const next = response.data.cursor?.trim();
    if (!next) break;
    cursor = next;
  }
  return fills;
}

async function loadMarketResults(
  tickers: string[],
): Promise<Map<string, "yes" | "no">> {
  const out = new Map<string, "yes" | "no">();
  for (const ticker of tickers) {
    try {
      const market = await getMarketLiveOrHistorical(ticker);
      if (marketHasBinaryOutcome(market)) {
        out.set(ticker, market.result as "yes" | "no");
      }
    } catch {
      // skip
    }
  }
  return out;
}

function fmtMoney(n: number): string {
  return n >= 0 ? `$${n.toFixed(2)}` : `-$${Math.abs(n).toFixed(2)}`;
}

function printReport(report: LossAnalysisReport, projectId: string, out: string): void {
  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║ KALSHI TRADER — LOSS ANALYSIS                            ║");
  console.log("╚══════════════════════════════════════════════════════════╝");
  console.log(`  Project:   ${projectId}`);
  console.log(`  JSON:      ${out}`);
  console.log(`  Docs:      ${report.scope.totalDocuments}`);
  console.log(
    `  Settled:   ${report.scope.settledCount}  (${report.scope.winCount}W / ${report.scope.lossCount}L / ${report.scope.flatCount} flat)`,
  );

  const t = report.totals;
  console.log("\n--- P&L totals ---");
  console.log(`  All settled P&L:        ${fmtMoney(t.allSettledPnl)}`);
  console.log(`  All losses (sum):       ${fmtMoney(t.allLosses)}`);
  console.log(`  Live bot losses:        ${fmtMoney(t.liveBotLosses)}`);
  console.log(`  External import losses: ${fmtMoney(t.externalLosses)}`);
  console.log(`  Paper losses:           ${fmtMoney(t.paperLosses)}`);
  console.log(`  Losses excl. external:  ${fmtMoney(t.lossesExcludingExternal)}`);
  console.log(`  Losses excl. paper:     ${fmtMoney(t.lossesExcludingPaper)}`);
  console.log(`  Losses excl. high flags:${fmtMoney(t.lossesExcludingFlaggedHigh)}`);
  console.log(
    `  Adjusted P&L (fix high): ${fmtMoney(t.adjustedPnlExcludingHighIssues)}`,
  );

  console.log("\n--- Issue summary ---");
  if (report.issueSummary.length === 0) {
    console.log("  No issues detected.");
  } else {
    for (const row of report.issueSummary) {
      console.log(
        `  ${row.kind.padEnd(28)} n=${String(row.count).padStart(3)}  excess~${fmtMoney(row.totalExcessLossEstimate)}`,
      );
    }
  }

  const high = report.issues.filter((i) => i.severity === "high").slice(0, 20);
  if (high.length > 0) {
    console.log("\n--- Top high-severity issues ---");
    for (const issue of high) {
      console.log(
        `  [${issue.kind}] ${issue.ticker}  stored=${fmtMoney(issue.storedPnl)}${issue.suggestedPnl !== undefined ? `  suggested=${fmtMoney(issue.suggestedPnl)}` : ""}  excess~${fmtMoney(issue.excessLossEstimate)}`,
      );
      console.log(`    ${issue.message}`);
      console.log(`    trades: ${issue.tradeIds.join(", ")}`);
    }
  }

  if (report.duplicateGroups.length > 0) {
    console.log("\n--- Duplicate groups ---");
    for (const g of report.duplicateGroups.slice(0, 15)) {
      console.log(
        `  ${g.kind} ${g.key}  combined=${fmtMoney(g.combinedPnl)}  ids=${g.tradeIds.join(", ")}`,
      );
    }
  }

  console.log("\n--- Worst losses ---");
  for (const row of report.worstLosses.slice(0, 15)) {
    const tags = [
      row.external ? "external" : null,
      row.paperTrade ? "paper" : null,
      row.flags.length > 0 ? row.flags.join("+") : null,
    ]
      .filter(Boolean)
      .join(" ");
    console.log(
      `  ${fmtMoney(row.pnl).padStart(10)}  cost=${fmtMoney(row.totalCost).padStart(8)}  ${row.ticker.slice(0, 36).padEnd(36)}${tags ? `  [${tags}]` : ""}`,
    );
  }

  const divergent = report.tickerGroups.filter(
    (g) =>
      g.firestoreVsKalshiDelta !== undefined &&
      Math.abs(g.firestoreVsKalshiDelta) > 0.5,
  );
  if (divergent.length > 0) {
    console.log("\n--- Ticker vs Kalshi settlement (loss tickers) ---");
    for (const g of divergent.slice(0, 15)) {
      console.log(
        `  ${g.ticker.slice(0, 40).padEnd(40)} fs=${fmtMoney(g.totalPnl)}  kalshi=${fmtMoney(g.kalshiSettlementPnl ?? 0)}  Δ=${fmtMoney(g.firestoreVsKalshiDelta ?? 0)}  n=${g.tradeCount}`,
      );
    }
  }
}

async function main(): Promise<void> {
  const projectId = initAdmin();
  const out = outputPath();

  console.log("[analyze:losses] Loading Firestore trades...");
  const snap = await admin
    .firestore()
    .collection("trades")
    .orderBy("createdAt", "asc")
    .get();
  const trades = snap.docs.map((d) => asTrade(d.id, d.data()));

  let settlementByTicker: Map<string, import("../services/kalshi-settlement-pnl").RealSettlementPnl> | undefined;
  let fills: Fill[] | undefined;
  let marketResultByTicker: Map<string, "yes" | "no"> | undefined;

  if (kalshiConfigured()) {
    console.log("[analyze:losses] Fetching Kalshi settlements + fills...");
    const subaccount = optionalNum("KALSHI_SUBACCOUNT");
    const minTs = minSettlementTsFromTrades(trades);
    settlementByTicker = await fetchAllSettlementPnlByTicker({ minTs, subaccount });
    const portfolioApi = buildKalshiClients();
    fills = await fetchAllFills(portfolioApi, subaccount);

    const lossTickers = [
      ...new Set(
        trades
          .filter((t) => t.status === "settled" && (t.pnl ?? 0) < -0.005)
          .map((t) => t.ticker),
      ),
    ];
    console.log(
      `[analyze:losses] Loading market results for ${lossTickers.length} loss tickers...`,
    );
    marketResultByTicker = await loadMarketResults(lossTickers);
  } else {
    console.log(
      "[analyze:losses] Kalshi keys not set — Firestore-only analysis (no settlement/fill cross-check).",
    );
  }

  const report = analyzeLosses(trades, {
    settlementByTicker,
    fills,
    marketResultByTicker,
  });

  printReport(report, projectId, out);

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(
    out,
    JSON.stringify({ projectId, outputPath: out, ...report }, null, 2),
    "utf8",
  );
  console.log(`\nWrote ${out}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

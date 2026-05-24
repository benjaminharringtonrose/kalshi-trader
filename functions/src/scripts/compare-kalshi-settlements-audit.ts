/**
 * Read-only audit: Firestore settled P&L vs Kalshi GET /portfolio/settlements.
 * Does NOT write to Firestore or update any trade rows.
 *
 * Required env: KALSHI_API_KEY, KALSHI_PRIVATE_KEY_PEM (+ Firestore auth)
 * Optional: KALSHI_BASE_URL, KALSHI_SUBACCOUNT, SETTLEMENTS_AUDIT_OUT
 *
 * Run: cd functions && npm run audit:kalshi:settlements
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import { config as loadEnv } from "dotenv";
import {
  Configuration,
  PortfolioApi,
  type Settlement,
} from "kalshi-typescript";
import type { TradeRecord } from "../types";
import { isExternalTrade } from "../utils/trade-filters";
import {
  throttleKalshiRest,
  withRateLimitRetries,
} from "../services/kalshi-rate-limit";

loadEnv({ path: path.resolve(process.cwd(), ".env") });

const DEFAULT_PROJECT = "kalshi-trader-1476b";
const DEFAULT_BASE_URL = "https://api.elections.kalshi.com/trade-api/v2";
const PAGE_LIMIT = 100;
const PAGE_DELAY_MS = 250;

function requireEnv(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}

function optionalEnv(key: string, fallback: string): string {
  return process.env[key]?.trim() || fallback;
}

function optionalNum(key: string): number | undefined {
  const raw = process.env[key]?.trim();
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function outputPath(): string {
  const override = process.env["SETTLEMENTS_AUDIT_OUT"]?.trim();
  if (!override) {
    return path.resolve(process.cwd(), "reports", "kalshi-settlements-audit.json");
  }
  return path.isAbsolute(override)
    ? override
    : path.resolve(process.cwd(), override);
}

function initAdmin(): void {
  if (admin.apps.length) return;
  const localKeyPath = path.resolve(process.cwd(), "service-account.json");
  admin.initializeApp({
    credential: admin.credential.cert(localKeyPath),
    projectId: process.env.GCLOUD_PROJECT ?? DEFAULT_PROJECT,
  });
}

function asTrade(id: string, data: admin.firestore.DocumentData): TradeRecord {
  return { ...(data as TradeRecord), id };
}

function parseSettlementPnl(row: Settlement): number | null {
  const revRaw = row.revenue;
  if (typeof revRaw !== "number" || !Number.isFinite(revRaw)) return null;
  const revenueDollars = revRaw / 100;
  const y = parseFloat(String(row.yes_total_cost_dollars ?? ""));
  const n = parseFloat(String(row.no_total_cost_dollars ?? ""));
  if (!Number.isFinite(y) || !Number.isFinite(n)) return null;
  return round2(revenueDollars - (y + n));
}

async function fetchAllSettlements(
  api: PortfolioApi,
  subaccount?: number,
): Promise<Settlement[]> {
  const rows: Settlement[] = [];
  let cursor: string | undefined;

  for (;;) {
    const response = await withRateLimitRetries(
      "getSettlements",
      () =>
        throttleKalshiRest(() =>
          api.getSettlements(
            PAGE_LIMIT,
            cursor,
            undefined,
            undefined,
            undefined,
            undefined,
            subaccount,
          ),
        ),
    );
    rows.push(...(response.data.settlements ?? []));
    const next = response.data.cursor?.trim();
    if (!next) break;
    cursor = next;
    if (PAGE_DELAY_MS > 0) {
      await new Promise((r) => setTimeout(r, PAGE_DELAY_MS));
    }
  }
  return rows;
}

function sumByTicker(
  trades: TradeRecord[],
): Map<string, { pnl: number; count: number; cost: number }> {
  const map = new Map<string, { pnl: number; count: number; cost: number }>();
  for (const t of trades) {
    if (t.status !== "settled" || t.pnl == null) continue;
    const cur = map.get(t.ticker) ?? { pnl: 0, count: 0, cost: 0 };
    cur.pnl = round2(cur.pnl + t.pnl);
    cur.cost = round2(cur.cost + t.totalCost);
    cur.count += 1;
    map.set(t.ticker, cur);
  }
  return map;
}

function sumKalshiByTicker(
  settlements: Settlement[],
): Map<string, { pnl: number; count: number; cost: number }> {
  const map = new Map<string, { pnl: number; count: number; cost: number }>();
  for (const row of settlements) {
    const pnl = parseSettlementPnl(row);
    if (pnl == null || !row.ticker) continue;
    const y = parseFloat(String(row.yes_total_cost_dollars ?? ""));
    const n = parseFloat(String(row.no_total_cost_dollars ?? ""));
    const cost = round2(y + n);
    const cur = map.get(row.ticker) ?? { pnl: 0, count: 0, cost: 0 };
    cur.pnl = round2(cur.pnl + pnl);
    cur.cost = round2(cur.cost + cost);
    cur.count += 1;
    map.set(row.ticker, cur);
  }
  return map;
}

async function main(): Promise<void> {
  initAdmin();
  const out = outputPath();
  const subaccount = optionalNum("KALSHI_SUBACCOUNT");

  const configuration = new Configuration({
    apiKey: requireEnv("KALSHI_API_KEY"),
    privateKeyPem: requireEnv("KALSHI_PRIVATE_KEY_PEM"),
    basePath: optionalEnv("KALSHI_BASE_URL", DEFAULT_BASE_URL),
  });
  const api = new PortfolioApi(configuration);

  console.log("[audit:settlements] Loading Firestore trades (read-only)...");
  const snap = await admin.firestore().collection("trades").get();
  const trades = snap.docs.map((d) => asTrade(d.id, d.data()));

  const settled = trades.filter((t) => t.status === "settled" && t.pnl != null);
  const liveBot = settled.filter(
    (t) => !isExternalTrade(t) && t.paperTrade !== true,
  );
  const external = settled.filter((t) => isExternalTrade(t));

  console.log("[audit:settlements] Fetching Kalshi settlements (read-only)...");
  const settlements = await fetchAllSettlements(api, subaccount);
  const kalshiTotal = round2(
    settlements.reduce((s, row) => s + (parseSettlementPnl(row) ?? 0), 0),
  );

  let positionsRealized: number | null = null;
  try {
    const posRes = await api.getPositions(
      undefined,
      100,
      "position,total_traded",
      undefined,
      undefined,
      subaccount,
    );
    positionsRealized = round2(
      (posRes.data.market_positions ?? []).reduce(
        (sum, p) => sum + parseFloat(String(p.realized_pnl_dollars ?? "0")),
        0,
      ),
    );
  } catch {
  }

  const fsLiveByTicker = sumByTicker(liveBot);
  const fsAllByTicker = sumByTicker(settled);
  const kalshiByTicker = sumKalshiByTicker(settlements);

  const tickerCompare: Array<{
    ticker: string;
    firestoreLiveBotPnl: number;
    firestoreLiveBotRows: number;
    kalshiSettlementPnl: number;
    kalshiSettlementRows: number;
    deltaLiveVsKalshi: number;
  }> = [];

  const tickers = new Set([
    ...fsLiveByTicker.keys(),
    ...kalshiByTicker.keys(),
  ]);
  for (const ticker of tickers) {
    const fs = fsLiveByTicker.get(ticker) ?? { pnl: 0, count: 0, cost: 0 };
    const ks = kalshiByTicker.get(ticker) ?? { pnl: 0, count: 0, cost: 0 };
    if (fs.count === 0 && ks.count === 0) continue;
    const delta = round2(fs.pnl - ks.pnl);
    if (Math.abs(delta) < 0.01 && fs.count > 0 && ks.count > 0) continue;
    tickerCompare.push({
      ticker,
      firestoreLiveBotPnl: fs.pnl,
      firestoreLiveBotRows: fs.count,
      kalshiSettlementPnl: ks.pnl,
      kalshiSettlementRows: ks.count,
      deltaLiveVsKalshi: delta,
    });
  }
  tickerCompare.sort(
    (a, b) => Math.abs(b.deltaLiveVsKalshi) - Math.abs(a.deltaLiveVsKalshi),
  );

  const fsLiveTotal = round2(liveBot.reduce((s, t) => s + t.pnl!, 0));
  const fsAllTotal = round2(settled.reduce((s, t) => s + t.pnl!, 0));
  const fsExternalTotal = round2(external.reduce((s, t) => s + t.pnl!, 0));

  const kalshiTickersWithFsLive = [...fsLiveByTicker.keys()].filter((t) =>
    kalshiByTicker.has(t),
  );
  const kalshiPnlOnBotTickers = round2(
    kalshiTickersWithFsLive.reduce(
      (s, t) => s + (kalshiByTicker.get(t)?.pnl ?? 0),
      0,
    ),
  );

  const report = {
    generatedAt: new Date().toISOString(),
    readOnly: true,
    outputPath: out,
    counts: {
      firestoreSettled: settled.length,
      firestoreLiveBot: liveBot.length,
      firestoreExternal: external.length,
      kalshiSettlementRows: settlements.length,
      kalshiUniqueTickers: kalshiByTicker.size,
      divergentTickers: tickerCompare.length,
    },
    totals: {
      firestoreLiveBotPnl: fsLiveTotal,
      firestoreAllSettledPnl: fsAllTotal,
      firestoreExternalPnl: fsExternalTotal,
      kalshiSettlementsSumAllRows: kalshiTotal,
      kalshiSettlementsOnLiveBotTickers: kalshiPnlOnBotTickers,
      deltaLiveBotVsKalshiOnSharedTickers: round2(
        fsLiveTotal - kalshiPnlOnBotTickers,
      ),
      deltaLiveBotVsKalshiAllSettlements: round2(fsLiveTotal - kalshiTotal),
      kalshiPositionsRealizedPnl: positionsRealized,
    },
    interpretation: {
      note:
        "Kalshi settlements are account-level per market row; Firestore is per bot trade row. " +
        "Shared-ticker comparison is the fairest bot check. All-rows Kalshi sum includes manual/external markets not in bot Firestore.",
      expectedChartPnlIfKalshiGroundTruth:
        "If bot Firestore perfectly matches Kalshi for bot markets only, firestoreLiveBotPnl ≈ kalshiSettlementsOnLiveBotTickers.",
    },
    topDivergences: tickerCompare.slice(0, 25),
  };

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2), "utf8");

  console.log("\n=== Kalshi settlements audit (read-only) ===");
  console.log(`  Firestore live bot P&L:     $${fsLiveTotal.toFixed(2)}`);
  console.log(
    `  Kalshi settlements (all):    $${kalshiTotal.toFixed(2)}  (${settlements.length} rows)`,
  );
  console.log(
    `  Kalshi on bot tickers only:  $${kalshiPnlOnBotTickers.toFixed(2)}  (${kalshiTickersWithFsLive.length} tickers)`,
  );
  console.log(
    `  Delta (bot FS − Kalshi bot): $${round2(fsLiveTotal - kalshiPnlOnBotTickers).toFixed(2)}`,
  );
  if (positionsRealized != null) {
    console.log(
      `  Kalshi positions realized:   $${positionsRealized.toFixed(2)}  (API cross-check)`,
    );
  }
  console.log(`  Divergent tickers:           ${tickerCompare.length}`);
  console.log(`  JSON: ${out}\n`);

  if (tickerCompare.length > 0) {
    console.log("  Top ticker divergences (Firestore live bot − Kalshi):");
    for (const row of tickerCompare.slice(0, 8)) {
      console.log(
        `    ${row.deltaLiveVsKalshi >= 0 ? "+" : ""}${row.deltaLiveVsKalshi.toFixed(2)}  ${row.ticker}  (FS ${row.firestoreLiveBotRows} rows $${row.firestoreLiveBotPnl.toFixed(2)} vs Kalshi ${row.kalshiSettlementRows} row(s) $${row.kalshiSettlementPnl.toFixed(2)})`,
      );
    }
  }
}

main().catch((err) => {
  console.error("[audit:settlements] Failed:", err);
  process.exit(1);
});

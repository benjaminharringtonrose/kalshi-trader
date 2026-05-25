/**
 * Reconcile Firestore trade records against Kalshi fills and market results.
 *
 * Required env:
 * - KALSHI_API_KEY
 * - KALSHI_PRIVATE_KEY_PEM
 *
 * Auth for Firestore:
 * - GOOGLE_APPLICATION_CREDENTIALS, or
 * - functions/service-account.json, or
 * - ADC fallback
 *
 * Optional env:
 * - KALSHI_BASE_URL
 * - KALSHI_SUBACCOUNT
 * - TRADE_RECONCILE_OUT
 *
 * Run:
 *   cd functions && npm run reconcile:trade:pnl
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";
import {
  Configuration,
  MarketApi,
  PortfolioApi,
  type Fill,
  type Market,
} from "kalshi-typescript";
import type { TradeRecord } from "../types";
import { fillOutcomeSide, fillIsBuy } from "../utils/fill-compat";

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
  if (!Number.isFinite(parsed)) {
    throw new Error(`Environment variable ${key} must be numeric, got: ${raw}`);
  }
  return parsed;
}

function outputPath(): string {
  const override = process.env["TRADE_RECONCILE_OUT"]?.trim();
  if (!override) {
    return path.resolve(process.cwd(), "reports", "trade-pnl-reconciliation.json");
  }
  return path.isAbsolute(override)
    ? override
    : path.resolve(process.cwd(), override);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function toNum(value: string | number | undefined | null): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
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

function buildKalshiClients(): { portfolioApi: PortfolioApi; marketApi: MarketApi } {
  const configuration = new Configuration({
    apiKey: requireEnv("KALSHI_API_KEY"),
    privateKeyPem: requireEnv("KALSHI_PRIVATE_KEY_PEM"),
    basePath: optionalEnv("KALSHI_BASE_URL", DEFAULT_BASE_URL),
  });
  return {
    portfolioApi: new PortfolioApi(configuration),
    marketApi: new MarketApi(configuration),
  };
}

async function fetchAllFills(api: PortfolioApi, subaccount?: number): Promise<Fill[]> {
  const fills: Fill[] = [];
  let cursor: string | undefined = undefined;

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
    const nextCursor = response.data.cursor?.trim();
    if (!nextCursor) break;
    cursor = nextCursor;
  }

  return fills;
}

async function loadTrades(): Promise<TradeRecord[]> {
  const snap = await admin.firestore().collection("trades").orderBy("createdAt", "asc").get();
  return snap.docs.map((doc) => doc.data() as TradeRecord);
}

function orderIdsForTrade(trade: TradeRecord): string[] {
  return [trade.yesOrderId, trade.noOrderId].filter(Boolean);
}

function fillTimestamp(fill: Fill): string {
  if (fill.created_time) return fill.created_time;
  if (typeof fill.ts === "number" && Number.isFinite(fill.ts)) {
    return new Date(fill.ts * 1000).toISOString();
  }
  return "";
}

type FillStats = {
  buyCountYes: number;
  buyCountNo: number;
  sellCountYes: number;
  sellCountNo: number;
  grossBuyCost: number;
  grossSellProceeds: number;
  fees: number;
  netCashflow: number;
  fills: Array<{
    fillId: string;
    orderId: string;
    side: string;
    action: string;
    count: number;
    price: number;
    fee: number;
    createdAt: string;
  }>;
};

function summarizeFills(fills: Fill[]): FillStats {
  const out: FillStats = {
    buyCountYes: 0,
    buyCountNo: 0,
    sellCountYes: 0,
    sellCountNo: 0,
    grossBuyCost: 0,
    grossSellProceeds: 0,
    fees: 0,
    netCashflow: 0,
    fills: [],
  };

  for (const fill of fills) {
    const count = toNum(fill.count_fp);
    const side = fillOutcomeSide(fill);
    const price = side === "yes"
      ? toNum(fill.yes_price_dollars)
      : toNum(fill.no_price_dollars);
    const fee = toNum(fill.fee_cost);
    const gross = count * price;
    out.fees += fee;
    if (fillIsBuy(fill)) {
      out.grossBuyCost += gross;
      out.netCashflow -= gross + fee;
      if (side === "yes") out.buyCountYes += count;
      else out.buyCountNo += count;
    } else {
      out.grossSellProceeds += gross;
      out.netCashflow += gross - fee;
      if (side === "yes") out.sellCountYes += count;
      else out.sellCountNo += count;
    }
    out.fills.push({
      fillId: fill.fill_id,
      orderId: fill.order_id,
      side,
      action: fillIsBuy(fill) ? "buy" : "sell",
      count: round2(count),
      price,
      fee,
      createdAt: fillTimestamp(fill),
    });
  }

  out.grossBuyCost = round2(out.grossBuyCost);
  out.grossSellProceeds = round2(out.grossSellProceeds);
  out.fees = round2(out.fees);
  out.netCashflow = round2(out.netCashflow);
  out.buyCountYes = round2(out.buyCountYes);
  out.buyCountNo = round2(out.buyCountNo);
  out.sellCountYes = round2(out.sellCountYes);
  out.sellCountNo = round2(out.sellCountNo);
  return out;
}

function expectedSettlementPnl(trade: TradeRecord, result: string | null, fills: FillStats): number | null {
  if (result !== "yes" && result !== "no") return null;
  const payoutContracts = result === "yes" ? fills.buyCountYes : fills.buyCountNo;
  const payout = payoutContracts * 1.0;
  const totalEntryCost = fills.grossBuyCost + fills.fees;
  return round2(payout - totalEntryCost);
}

async function main(): Promise<void> {
  const projectId = initAdmin();
  const { portfolioApi, marketApi } = buildKalshiClients();
  const subaccount = optionalNum("KALSHI_SUBACCOUNT");
  const out = outputPath();

  console.log("[reconcile:trade:pnl] Loading Firestore trades...");
  const trades = await loadTrades();

  console.log("[reconcile:trade:pnl] Fetching Kalshi fills...");
  const fills = await fetchAllFills(portfolioApi, subaccount);

  const fillsByOrderId = new Map<string, Fill[]>();
  for (const fill of fills) {
    const existing = fillsByOrderId.get(fill.order_id) ?? [];
    existing.push(fill);
    fillsByOrderId.set(fill.order_id, existing);
  }

  const marketCache = new Map<string, Market | null>();
  async function getMarket(ticker: string): Promise<Market | null> {
    if (marketCache.has(ticker)) return marketCache.get(ticker) ?? null;
    try {
      const response = await marketApi.getMarket(ticker);
      const market = response.data.market ?? null;
      marketCache.set(ticker, market);
      return market;
    } catch {
      marketCache.set(ticker, null);
      return null;
    }
  }

  const reconciledTrades = [];
  const mismatches: Array<Record<string, unknown>> = [];
  let firestoreSettledPnlSum = 0;
  let expectedSettledPnlSum = 0;
  let firestoreTotalCostSum = 0;
  let fillEntryCostSum = 0;

  for (const trade of trades) {
    const orderIds = orderIdsForTrade(trade);
    const matchingFills = orderIds.flatMap((orderId) => fillsByOrderId.get(orderId) ?? []);
    const fillStats = summarizeFills(matchingFills);
    const fillEntryCost = round2(fillStats.grossBuyCost + fillStats.fees);
    const tradeContracts = round2(trade.yesContracts + trade.noContracts);
    const fillBuyContracts = round2(fillStats.buyCountYes + fillStats.buyCountNo);
    const market = trade.status === "settled" ? await getMarket(trade.ticker) : null;
    const marketResult = market?.result ?? null;
    const expectedPnl = trade.status === "settled"
      ? expectedSettlementPnl(trade, marketResult, fillStats)
      : null;

    const costDelta = round2(trade.totalCost - fillEntryCost);
    const contractDelta = round2(tradeContracts - fillBuyContracts);
    const pnlDelta = expectedPnl === null || trade.pnl === null
      ? null
      : round2(trade.pnl - expectedPnl);

    firestoreTotalCostSum += trade.totalCost;
    fillEntryCostSum += fillEntryCost;
    if (trade.status === "settled" && trade.pnl !== null) firestoreSettledPnlSum += trade.pnl;
    if (trade.status === "settled" && expectedPnl !== null) expectedSettledPnlSum += expectedPnl;

    const issueFlags = [
      orderIds.length === 0 ? "missing_order_ids" : null,
      matchingFills.length === 0 && orderIds.length > 0 ? "missing_kalshi_fills" : null,
      Math.abs(costDelta) > 0.01 ? "entry_cost_mismatch" : null,
      Math.abs(contractDelta) > 0.01 ? "entry_contract_mismatch" : null,
      pnlDelta !== null && Math.abs(pnlDelta) > 0.01 ? "settled_pnl_mismatch" : null,
      trade.status === "settled" && expectedPnl === null ? "missing_market_result" : null,
    ].filter((value): value is string => Boolean(value));

    const row = {
      tradeId: trade.id,
      ticker: trade.ticker,
      status: trade.status,
      createdAt: trade.createdAt,
      settledAt: trade.settledAt,
      orderIds,
      firestore: {
        totalCost: round2(trade.totalCost),
        totalFees: round2(trade.totalFees),
        yesContracts: round2(trade.yesContracts),
        noContracts: round2(trade.noContracts),
        pnl: trade.pnl,
      },
      kalshi: {
        marketResult,
        fillCount: matchingFills.length,
        entryCostFromFills: fillEntryCost,
        buyCountYes: fillStats.buyCountYes,
        buyCountNo: fillStats.buyCountNo,
        sellCountYes: fillStats.sellCountYes,
        sellCountNo: fillStats.sellCountNo,
        grossSellProceeds: fillStats.grossSellProceeds,
        expectedSettlementPnl: expectedPnl,
      },
      deltas: {
        costDelta,
        contractDelta,
        pnlDelta,
      },
      issueFlags,
    };

    reconciledTrades.push(row);
    if (issueFlags.length > 0) mismatches.push(row);
  }

  const payload = {
    fetchedAt: new Date().toISOString(),
    projectId,
    request: {
      baseUrl: optionalEnv("KALSHI_BASE_URL", DEFAULT_BASE_URL),
      subaccount: subaccount ?? null,
    },
    summary: {
      tradeCount: reconciledTrades.length,
      mismatchCount: mismatches.length,
      firestoreTotalCostSum: round2(firestoreTotalCostSum),
      kalshiEntryCostSum: round2(fillEntryCostSum),
      entryCostDeltaSum: round2(firestoreTotalCostSum - fillEntryCostSum),
      firestoreSettledPnlSum: round2(firestoreSettledPnlSum),
      kalshiExpectedSettledPnlSum: round2(expectedSettledPnlSum),
      settledPnlDeltaSum: round2(firestoreSettledPnlSum - expectedSettledPnlSum),
      mismatchCountsByFlag: mismatches.reduce<Record<string, number>>((acc, row) => {
        for (const flag of (row.issueFlags as string[])) {
          acc[flag] = (acc[flag] ?? 0) + 1;
        }
        return acc;
      }, {}),
      topMismatches: [...mismatches]
        .sort((a, b) => {
          const aMag = Math.max(
            Math.abs((a.deltas as { costDelta: number }).costDelta),
            Math.abs(((a.deltas as { pnlDelta: number | null }).pnlDelta) ?? 0),
          );
          const bMag = Math.max(
            Math.abs((b.deltas as { costDelta: number }).costDelta),
            Math.abs(((b.deltas as { pnlDelta: number | null }).pnlDelta) ?? 0),
          );
          return bMag - aMag;
        })
        .slice(0, 100),
    },
    trades: reconciledTrades,
  };

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  console.log(
    `[reconcile:trade:pnl] Wrote ${out}\n` +
      `  trades=${payload.summary.tradeCount}\n` +
      `  mismatches=${payload.summary.mismatchCount}\n` +
      `  entryCostDeltaSum=$${payload.summary.entryCostDeltaSum.toFixed(2)}\n` +
      `  settledPnlDeltaSum=$${payload.summary.settledPnlDeltaSum.toFixed(2)}`,
  );
}

main().catch((err) => {
  console.error("[reconcile:trade:pnl] Failed:", err);
  process.exitCode = 1;
});

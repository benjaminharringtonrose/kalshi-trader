/**
 * Fetch account-side balance / positions / fills from Kalshi and write a JSON report.
 *
 * Required env:
 * - KALSHI_API_KEY
 * - KALSHI_PRIVATE_KEY_PEM
 *
 * Optional env:
 * - KALSHI_BASE_URL (default: elections API v2)
 * - KALSHI_SUBACCOUNT (omit to fetch fills across all subaccounts; balance/positions default to primary)
 * - KALSHI_PNL_OUT (absolute or relative path)
 *
 * Run:
 *   cd functions && KALSHI_API_KEY=... KALSHI_PRIVATE_KEY_PEM="$(cat private.pem)" npm run fetch:kalshi:pnl
 */

import * as fs from "fs";
import * as path from "path";
import {
  Configuration,
  PortfolioApi,
  type Fill,
  type MarketPosition,
} from "kalshi-typescript";
import { fillOutcomeSide, fillIsBuy } from "../utils/fill-compat";

const DEFAULT_BASE_URL = "https://api.elections.kalshi.com/trade-api/v2";
const DEFAULT_OUT = "reports/kalshi-pnl.json";
const PAGE_LIMIT = 100;

function requireEnv(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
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
  const override = process.env["KALSHI_PNL_OUT"]?.trim();
  if (!override) return path.resolve(process.cwd(), DEFAULT_OUT);
  return path.isAbsolute(override)
    ? override
    : path.resolve(process.cwd(), override);
}

function toNum(value: string | number | undefined | null): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function isoFromLegacyTsSeconds(fill: Fill): string | null {
  if (typeof fill.ts === "number" && Number.isFinite(fill.ts)) {
    return new Date(fill.ts * 1000).toISOString();
  }
  return null;
}

function fillTimestamp(fill: Fill): string | null {
  return fill.created_time ?? isoFromLegacyTsSeconds(fill);
}

function sidePrice(fill: Fill): number {
  return fillOutcomeSide(fill) === "yes"
    ? toNum(fill.yes_price_dollars)
    : toNum(fill.no_price_dollars);
}

function fillSignedCashflow(fill: Fill): number {
  const count = toNum(fill.count_fp);
  const price = sidePrice(fill);
  const fee = toNum(fill.fee_cost);
  const gross = count * price;
  return fillIsBuy(fill) ? -(gross + fee) : gross - fee;
}

function buildClient(): PortfolioApi {
  const apiKey = requireEnv("KALSHI_API_KEY");
  const privateKeyPem = requireEnv("KALSHI_PRIVATE_KEY_PEM");
  const baseUrl = optionalEnv("KALSHI_BASE_URL", DEFAULT_BASE_URL);
  const configuration = new Configuration({
    apiKey,
    privateKeyPem,
    basePath: baseUrl,
  });
  return new PortfolioApi(configuration);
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
    const page = response.data.fills ?? [];
    fills.push(...page);
    const nextCursor = response.data.cursor?.trim();
    if (!nextCursor) break;
    cursor = nextCursor;
  }

  return fills;
}

async function fetchAllPositions(
  api: PortfolioApi,
  subaccount?: number,
): Promise<MarketPosition[]> {
  const positions: MarketPosition[] = [];
  let cursor: string | undefined = undefined;

  for (;;) {
    const response = await api.getPositions(
      cursor,
      PAGE_LIMIT,
      "position,total_traded",
      undefined,
      undefined,
      subaccount,
    );
    const page = response.data.market_positions ?? [];
    positions.push(...page);
    const nextCursor = response.data.cursor?.trim();
    if (!nextCursor) break;
    cursor = nextCursor;
  }

  return positions;
}

async function main(): Promise<void> {
  const api = buildClient();
  const subaccount = optionalNum("KALSHI_SUBACCOUNT");
  const out = outputPath();

  console.log("[fetch:kalshi:pnl] Fetching balance...");
  const balanceRes = await api.getBalance(subaccount);

  console.log("[fetch:kalshi:pnl] Fetching positions...");
  const positions = await fetchAllPositions(api, subaccount);

  console.log("[fetch:kalshi:pnl] Fetching fills...");
  const fills = await fetchAllFills(api, subaccount);

  const balanceDollars = balanceRes.data.balance / 100;
  const portfolioValueDollars = balanceRes.data.portfolio_value / 100;
  const accountValueDollars = balanceDollars + portfolioValueDollars;

  const realizedPnlFromPositions = round2(
    positions.reduce((sum, pos) => sum + toNum(pos.realized_pnl_dollars), 0),
  );
  const feesPaidFromPositions = round2(
    positions.reduce((sum, pos) => sum + toNum(pos.fees_paid_dollars), 0),
  );
  const marketExposureDollars = round2(
    positions.reduce((sum, pos) => sum + toNum(pos.market_exposure_dollars), 0),
  );
  const totalTradedDollars = round2(
    positions.reduce((sum, pos) => sum + toNum(pos.total_traded_dollars), 0),
  );

  const fillsSorted = [...fills].sort((a, b) => {
    const aTs = Date.parse(fillTimestamp(a) ?? "") || 0;
    const bTs = Date.parse(fillTimestamp(b) ?? "") || 0;
    return aTs - bTs;
  });

  let runningCashflow = 0;
  const fillsWithCashflow = fillsSorted.map((fill) => {
    const count = toNum(fill.count_fp);
    const price = sidePrice(fill);
    const fee = toNum(fill.fee_cost);
    const signedCashflow = round2(fillSignedCashflow(fill));
    runningCashflow = round2(runningCashflow + signedCashflow);
    return {
      fillId: fill.fill_id,
      orderId: fill.order_id,
      ticker: fill.ticker,
      side: fillOutcomeSide(fill),
      action: fillIsBuy(fill) ? "buy" : "sell",
      count: round2(count),
      price,
      fee,
      isTaker: fill.is_taker,
      createdAt: fillTimestamp(fill),
      signedCashflow,
      runningNetCashflow: runningCashflow,
    };
  });

  const fillsSummary = {
    count: fillsWithCashflow.length,
    buys: fillsWithCashflow.filter((f) => f.action === "buy").length,
    sells: fillsWithCashflow.filter((f) => f.action === "sell").length,
    totalFees: round2(fillsWithCashflow.reduce((sum, fill) => sum + fill.fee, 0)),
    netCashflow: round2(
      fillsWithCashflow.reduce((sum, fill) => sum + fill.signedCashflow, 0),
    ),
    firstFillAt: fillsWithCashflow[0]?.createdAt ?? null,
    lastFillAt: fillsWithCashflow[fillsWithCashflow.length - 1]?.createdAt ?? null,
  };

  const positionsSorted = [...positions]
    .map((pos) => ({
      ticker: pos.ticker,
      position: toNum(pos.position_fp),
      totalTradedDollars: round2(toNum(pos.total_traded_dollars)),
      marketExposureDollars: round2(toNum(pos.market_exposure_dollars)),
      realizedPnlDollars: round2(toNum(pos.realized_pnl_dollars)),
      feesPaidDollars: round2(toNum(pos.fees_paid_dollars)),
      lastUpdatedTs: pos.last_updated_ts,
    }))
    .sort((a, b) => Math.abs(b.realizedPnlDollars) - Math.abs(a.realizedPnlDollars));

  const payload = {
    fetchedAt: new Date().toISOString(),
    request: {
      baseUrl: optionalEnv("KALSHI_BASE_URL", DEFAULT_BASE_URL),
      subaccount: subaccount ?? null,
    },
    summary: {
      balanceDollars: round2(balanceDollars),
      portfolioValueDollars: round2(portfolioValueDollars),
      accountValueDollars: round2(accountValueDollars),
      realizedPnlFromPositions,
      feesPaidFromPositions,
      openMarketExposureDollars: marketExposureDollars,
      totalTradedDollars,
      positionCount: positionsSorted.length,
      fills: fillsSummary,
    },
    positions: positionsSorted,
    fills: fillsWithCashflow,
  };

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  console.log(
    `[fetch:kalshi:pnl] Wrote ${out}\n` +
      `  balance=$${round2(balanceDollars).toFixed(2)}\n` +
      `  portfolioValue=$${round2(portfolioValueDollars).toFixed(2)}\n` +
      `  accountValue=$${round2(accountValueDollars).toFixed(2)}\n` +
      `  realizedPnlFromPositions=$${realizedPnlFromPositions.toFixed(2)}\n` +
      `  openMarketExposure=$${marketExposureDollars.toFixed(2)}\n` +
      `  fills=${fillsWithCashflow.length}`,
  );
}

main().catch((err) => {
  console.error("[fetch:kalshi:pnl] Failed:", err);
  process.exitCode = 1;
});

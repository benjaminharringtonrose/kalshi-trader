/**
 * Estimate how many historical YES entries on 15m crypto would be blocked at entry
 * by RSI caps 78 (legacy) vs 72 (15m YES).
 *
 *   cd functions && npm run build && node lib/scripts/measure-rsi-15m-yes-blocks.js
 */
import * as dotenv from "dotenv";
import * as path from "path";
import { CBAdvancedTradeClient } from "coinbase-api";
import { buildMomentumConfigFromEnv } from "../config";
import { loadTrades } from "../services/firestore-service";
import { ensureAdminApp } from "../utils/firebase-admin-init";
import {
  KALSHI_PREFIX_TO_COINBASE,
  type CandleRow,
} from "../services/coinbase-service";
import {
  isKalshi15mCryptoTicker,
  yesRsiExhaustionMaxForTicker,
} from "../utils/rsi-entry";
import type { TradeRecord } from "../types";

const FUNCTIONS_ROOT = path.resolve(__dirname, "..", "..");
dotenv.config({ path: path.join(FUNCTIONS_ROOT, ".env") });

function computeRSI(candles: CandleRow[], period = 14): number {
  if (candles.length < period + 1) return 50;
  const changes: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    changes.push(candles[i]!.close - candles[i - 1]!.close);
  }
  const recent = changes.slice(-period);
  let avgGain = 0;
  let avgLoss = 0;
  for (const c of recent) {
    if (c > 0) avgGain += c;
    else avgLoss += Math.abs(c);
  }
  avgGain /= period;
  avgLoss /= period;
  if (avgLoss === 0) return 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

async function fetchCandlesAt(
  client: CBAdvancedTradeClient,
  productId: string,
  endUnixSec: number,
): Promise<CandleRow[]> {
  const start = endUnixSec - 20 * 60 - 120;
  const resp = await client.getProductCandles({
    product_id: productId,
    granularity: "ONE_MINUTE",
    start: String(start),
    end: String(endUnixSec + 60),
  });
  const raw = (
    resp as {
      candles?: Array<{
        start: string;
        open: string;
        high: string;
        low: string;
        close: string;
        volume: string;
      }>;
    }
  ).candles;
  if (!raw?.length) return [];
  return raw
    .map((c) => ({
      start: parseInt(c.start, 10),
      open: parseFloat(c.open),
      high: parseFloat(c.high),
      low: parseFloat(c.low),
      close: parseFloat(c.close),
      volume: parseFloat(c.volume),
    }))
    .sort((a, b) => a.start - b.start);
}

function kalshiPrefixForCoinbase(ticker: string): string | undefined {
  const eventTicker = ticker.split("-")[0] ?? ticker;
  for (const prefix of Object.keys(KALSHI_PREFIX_TO_COINBASE)) {
    if (eventTicker === prefix || eventTicker.startsWith(prefix)) {
      return prefix;
    }
  }
  const stripped = eventTicker.replace(/\d+[Mm]$/, "");
  return KALSHI_PREFIX_TO_COINBASE[stripped] ? stripped : undefined;
}

async function main(): Promise<void> {
  ensureAdminApp();
  const mc = buildMomentumConfigFromEnv();
  const cap78 = mc.rsiExhaustionMaxEntry;
  const cap72 = yesRsiExhaustionMaxForTicker(
    "KXBTC15M-TEST",
    mc.rsiExhaustionMaxEntry,
    mc.rsiExhaustionMaxEntry15mYes,
  );

  const trades = await loadTrades();
  const yes15m = trades.filter((t) => {
    if (!isKalshi15mCryptoTicker(t.ticker)) return false;
    return (t.yesContracts ?? 0) > (t.noContracts ?? 0);
  });

  const apiKey = process.env["COINBASE_API_KEY"]?.trim();
  const apiSecret = process.env["COINBASE_API_SECRET"]?.trim();
  if (!apiKey || !apiSecret) {
    console.error("Need COINBASE_API_KEY and COINBASE_API_SECRET");
    process.exit(1);
  }
  const client = new CBAdvancedTradeClient({ apiKey, apiSecret });

  let withRsi = 0;
  let block78 = 0;
  let block72 = 0;
  let block72Only = 0;
  let fpBlock72 = 0;
  let fpTotal = 0;
  let fetchErrors = 0;
  let firstError: string | null = null;
  const newlyBlocked: Array<{
    ticker: string;
    createdAt: string;
    pnl: number;
    rsi: number;
    aiP: number | null;
  }> = [];

  const sample = [...yes15m]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 120);

  console.log(
    `15m YES trades in Firestore: ${yes15m.length} (sampling ${sample.length} most recent)`,
  );
  console.log(`RSI caps: legacy YES=${cap78}, 15m YES=${cap72}`);

  for (const t of sample) {
    const prefix = kalshiPrefixForCoinbase(t.ticker);
    const productId = prefix ? KALSHI_PREFIX_TO_COINBASE[prefix] : undefined;
    if (!productId) continue;
    const entryMs = Date.parse(t.createdAt);
    if (!Number.isFinite(entryMs)) continue;
    let rsi = 50;
    try {
      const candles = await fetchCandlesAt(
        client,
        productId,
        Math.floor(entryMs / 1000),
      );
      if (candles.length >= 5) rsi = computeRSI(candles);
    } catch (err) {
      fetchErrors++;
      if (!firstError) {
        firstError = err instanceof Error ? err.message : String(err);
      }
      await new Promise((r) => setTimeout(r, 50));
      continue;
    }
    withRsi++;
    const b78 = rsi > cap78;
    const b72 = rsi > cap72;
    if (b78) block78++;
    if (b72) block72++;
    if (b72 && !b78) {
      block72Only++;
      newlyBlocked.push({
        ticker: t.ticker,
        createdAt: t.createdAt,
        pnl: t.pnl ?? 0,
        rsi,
        aiP: t.aiPredWinProb ?? null,
      });
    }
    const settledLoss =
      t.status === "settled" &&
      t.pnl != null &&
      t.pnl < 0 &&
      t.aiPredWinProb != null;
    if (settledLoss) {
      fpTotal++;
      if (b72) fpBlock72++;
    }
    await new Promise((r) => setTimeout(r, 100));
  }

  console.log("\n=== Summary (Coinbase RSI at entry) ===");
  console.log(
    JSON.stringify(
      {
        yes15mTrades: yes15m.length,
        sampleSize: sample.length,
        fetchErrors,
        firstFetchError: firstError,
        withRsiAtEntry: withRsi,
        blockedAt78: block78,
        blockedAt72: block72,
        additionalBlocked72Only: block72Only,
        pctBlockedAt72: withRsi > 0 ? block72 / withRsi : 0,
        settledLossesWithAi: fpTotal,
        settledLossesBlockedAt72: fpBlock72,
      },
      null,
      2,
    ),
  );

  if (newlyBlocked.length > 0) {
    const losses = newlyBlocked.filter((r) => r.pnl < 0);
    const wins = newlyBlocked.filter((r) => r.pnl > 0);
    console.log("\n=== Additional blocks at 72 only (not 78) ===");
    console.log(
      `Count: ${newlyBlocked.length} (wins: ${wins.length}, losses: ${losses.length})`,
    );
    console.log(
      `Would-have-been P&L sum: ${newlyBlocked.reduce((s, r) => s + r.pnl, 0).toFixed(2)}`,
    );
    console.log("Worst 8 by P&L:");
    for (const r of [...newlyBlocked]
      .sort((a, b) => a.pnl - b.pnl)
      .slice(0, 8)) {
      console.log(
        `  ${r.createdAt.slice(0, 16)} ${r.ticker.split("-")[0]} rsi=${r.rsi.toFixed(0)} pnl=${r.pnl.toFixed(2)} ai=${r.aiP != null ? (r.aiP * 100).toFixed(0) + "%" : "—"}`,
      );
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

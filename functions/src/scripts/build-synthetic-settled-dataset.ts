/**
 * Harvest settled crypto markets from Kalshi (live + optional historical pages),
 * build hypothetical YES trades from 1m candlesticks near entry, write JSONL for GRU training.
 *
 * Does **not** write to Firestore. `train:gru` merges this file only when
 * `AI_TRAINING_SYNTHETIC_JSONL` points at it (default path in config).
 *
 *   cd functions && npm run build:synthetic-dataset
 *   cd functions && npm run build:synthetic-dataset -- --out src/gru/datasets/synthetic-settled.jsonl
 *
 * Requires `KALSHI_API_KEY` (and PEM if your Kalshi setup needs it) for market + candlestick APIs.
 * Loads `functions/.env` when present (same as `backtest-gru`).
 * Env: same Kalshi credentials as the bot. Optional:
 *   AI_SYNTHETIC_ENTRY_MINUTES_BEFORE_CLOSE (default 10)
 *   AI_SYNTHETIC_TAKER_FEE (default 0.01)
 *   AI_SYNTHETIC_HISTORICAL_MARKET_PAGES (default 0 = skip historical harvest)
 */

import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";
import {
  harvestHistoricalCryptoMarkets,
  harvestLiveSettledCryptoMarkets,
} from "../services/kalshi-settled-markets-harvest";
import { DEFAULT_SYNTHETIC_SETTLED_JSONL } from "../gru/datasets/training-data";
import { buildSyntheticTradeRecordsFromMarkets } from "../gru/datasets/synthetic-trade-dataset";
import type { Market } from "kalshi-typescript";

/** `lib/scripts` → package root; load `.env` so `npm run build:synthetic-dataset` picks up keys without `export`. */
const FUNCTIONS_ROOT = path.resolve(__dirname, "..", "..");
dotenv.config({ path: path.join(FUNCTIONS_ROOT, ".env") });
dotenv.config();

function optionalNumEnv(key: string, fallback: number): number {
  const raw = process.env[key]?.trim();
  if (!raw) return fallback;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

function parseArgs(argv: string[]): {
  out: string;
  skipLive: boolean;
  skipHistorical: boolean;
  maxHistoricalPages: number;
  minSettledTs?: number;
  maxSettledTs?: number;
} {
  let out = DEFAULT_SYNTHETIC_SETTLED_JSONL;
  let skipLive = false;
  let skipHistorical = false;
  let maxHistoricalPages = optionalNumEnv(
    "AI_SYNTHETIC_HISTORICAL_MARKET_PAGES",
    0,
  );
  let minSettledTs: number | undefined;
  let maxSettledTs: number | undefined;

  for (const a of argv) {
    if (a.startsWith("--out=")) out = a.slice("--out=".length).trim() || out;
    else if (a === "--skip-live") skipLive = true;
    else if (a === "--skip-historical") skipHistorical = true;
    else if (a.startsWith("--max-historical-pages=")) {
      const n = Number.parseInt(a.slice("--max-historical-pages=".length), 10);
      if (Number.isFinite(n)) maxHistoricalPages = Math.max(0, n);
    } else if (a.startsWith("--min-settled-ts=")) {
      const n = Number.parseInt(a.slice("--min-settled-ts=".length), 10);
      if (Number.isFinite(n)) minSettledTs = n;
    } else if (a.startsWith("--max-settled-ts=")) {
      const n = Number.parseInt(a.slice("--max-settled-ts=".length), 10);
      if (Number.isFinite(n)) maxSettledTs = n;
    }
  }

  if (skipHistorical) maxHistoricalPages = 0;

  return {
    out,
    skipLive,
    skipHistorical,
    maxHistoricalPages,
    minSettledTs,
    maxSettledTs,
  };
}

function requireKalshiCredentialsWhenNetworking(args: {
  skipLive: boolean;
  maxHistoricalPages: number;
}): void {
  if (args.skipLive && args.maxHistoricalPages <= 0) return;
  if (process.env.KALSHI_API_KEY?.trim()) return;
  console.error(
    "build:synthetic-dataset needs Kalshi API access. Set KALSHI_API_KEY (same as the bot).\n" +
      `Put it in ${path.join(FUNCTIONS_ROOT, ".env")} or export it in the shell.\n` +
      "If you use signed requests, set KALSHI_PRIVATE_KEY_PEM as well.",
  );
  process.exit(1);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  requireKalshiCredentialsWhenNetworking(args);
  const byTicker = new Map<string, Market>();

  if (!args.skipLive) {
    console.log("Harvesting live settled markets (per crypto series)...");
    const live = await harvestLiveSettledCryptoMarkets({
      minSettledTs: args.minSettledTs,
      maxSettledTs: args.maxSettledTs,
    });
    for (const m of live) byTicker.set(m.ticker, m);
    console.log(`  live unique tickers: ${live.length}`);
  }

  if (args.maxHistoricalPages > 0) {
    console.log(
      `Harvesting historical markets (max ${args.maxHistoricalPages} pages)...`,
    );
    const hist = await harvestHistoricalCryptoMarkets({
      maxPages: args.maxHistoricalPages,
    });
    for (const m of hist) byTicker.set(m.ticker, m);
    console.log(`  historical unique crypto-filtered: ${hist.length}`);
  }

  const markets = [...byTicker.values()];
  console.log(`Total unique markets to process: ${markets.length}`);
  if (markets.length === 0) {
    console.error("No markets harvested. Check filters and API credentials.");
    process.exit(1);
  }

  const entryMinutesBeforeClose = optionalNumEnv(
    "AI_SYNTHETIC_ENTRY_MINUTES_BEFORE_CLOSE",
    10,
  );
  const takerFeePerContract = optionalNumEnv("AI_SYNTHETIC_TAKER_FEE", 0.01);

  const { trades, skipped } = await buildSyntheticTradeRecordsFromMarkets(
    markets,
    {
      entryMinutesBeforeClose,
      takerFeePerContract,
      onProgress: (done, total) => {
        if (done % 25 === 0 || done === total) {
          console.log(`  built ${done}/${total}...`);
        }
      },
    },
  );

  const abs = path.isAbsolute(args.out)
    ? args.out
    : path.resolve(process.cwd(), args.out);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const lines = trades.map((t) => JSON.stringify(t));
  fs.writeFileSync(
    abs,
    `# synthetic-kalshi-settled v1\n${lines.join("\n")}\n`,
    "utf8",
  );

  console.log(`Wrote ${trades.length} rows to ${abs} (skipped ${skipped})`);
  console.log(
    `train:gru merges this file by default (AI_TRAINING_SYNTHETIC_JSONL=${DEFAULT_SYNTHETIC_SETTLED_JSONL}) when it exists.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

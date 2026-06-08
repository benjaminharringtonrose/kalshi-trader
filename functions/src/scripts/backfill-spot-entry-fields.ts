/**
 * Offline backfill of spot-at-entry fields on Firestore trades (bot history):
 * `entryRsi`, `entrySpotMomentumPct`, `entrySpotVsStrikePct`, `entryVolumeTrend`,
 * `entryAtrPct`, `entryEmaCrossAligned`.
 *
 * Requires:
 * - COINBASE_API_KEY / COINBASE_API_SECRET (or coinbase enabled in .env)
 * - Firestore credentials (GOOGLE_APPLICATION_CREDENTIALS or service-account.json)
 *
 * Run:
 *   cd functions && npm run backfill:spot-entry
 *   npm run backfill:spot-entry -- --dry-run
 *   npm run backfill:spot-entry -- --limit=500 --concurrency=2
 */

import * as dotenv from "dotenv";
import * as path from "path";
import { buildAiModelConfigFromEnv } from "../config";
import {
  enrichTradesSpotAtEntry,
  tradeNeedsSpotEntryBackfill,
  type CandleCacheKey,
} from "../bot/cycle/trade-spot-entry-enrichment";
import type { CandleRow } from "../services/coinbase-service";
import { CoinbaseService } from "../services/coinbase-service";
import { loadTrades, updateTradesBatch } from "../services/firestore-service";
import { ensureAdminApp } from "../utils/firebase-admin-init";
import { isExternalTrade } from "../utils/trade-filters";
import type { TradeRecord } from "../types";

const FUNCTIONS_ROOT = path.resolve(__dirname, "..", "..");
dotenv.config({ path: path.join(FUNCTIONS_ROOT, ".env") });

const DEFAULT_CHUNK_SIZE = 100;

type CliOptions = {
  dryRun: boolean;
  limit: number | null;
  concurrency: number;
  chunkSize: number;
  settledOnly: boolean;
  paceMs: number;
};

function parseArgs(argv: string[]): CliOptions {
  let dryRun = false;
  let limit: number | null = null;
  let concurrency = 2;
  let chunkSize = DEFAULT_CHUNK_SIZE;
  let settledOnly = false;
  let paceMs = 200;

  for (const arg of argv) {
    if (arg === "--dry-run") dryRun = true;
    else if (arg.startsWith("--limit=")) {
      const n = Number(arg.slice("--limit=".length));
      if (Number.isFinite(n) && n > 0) limit = Math.floor(n);
    } else if (arg.startsWith("--concurrency=")) {
      const n = Number(arg.slice("--concurrency=".length));
      if (Number.isFinite(n) && n > 0) concurrency = Math.floor(n);
    } else if (arg.startsWith("--chunk-size=")) {
      const n = Number(arg.slice("--chunk-size=".length));
      if (Number.isFinite(n) && n > 0) chunkSize = Math.floor(n);
    } else if (arg === "--settled-only") settledOnly = true;
    else if (arg.startsWith("--pace-ms=")) {
      const n = Number(arg.slice("--pace-ms=".length));
      if (Number.isFinite(n) && n >= 0) paceMs = Math.floor(n);
    }
  }

  return { dryRun, limit, concurrency, chunkSize, settledOnly, paceMs };
}

function isEligibleTrade(trade: TradeRecord, settledOnly: boolean): boolean {
  if (isExternalTrade(trade) || trade.synthetic === true) return false;
  if (settledOnly && trade.status !== "settled") return false;
  return true;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));

  if (!buildAiModelConfigFromEnv().enabled) {
    console.warn(
      "[backfill:spot-entry] AI_MODEL_ENABLED is false (continuing anyway)",
    );
  }

  ensureAdminApp();

  console.log("[backfill:spot-entry] Loading trades from Firestore...");
  const all = await loadTrades();
  const eligible = all.filter((t) => isEligibleTrade(t, opts.settledOnly));
  let targets = eligible.filter(tradeNeedsSpotEntryBackfill);
  targets.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  if (opts.limit !== null) {
    targets = targets.slice(0, opts.limit);
  }

  console.log(
    `[backfill:spot-entry] total=${all.length} eligible=${eligible.length} needBackfill=${targets.length}` +
      (opts.settledOnly ? " (settled only)" : ""),
  );

  if (targets.length === 0) {
    console.log("[backfill:spot-entry] Nothing to backfill.");
    return;
  }

  const coinbase = new CoinbaseService();
  coinbase.setCandleRequestMinIntervalMs(opts.paceMs);
  const candleCache = new Map<CandleCacheKey, CandleRow[]>();
  let enrichedTotal = 0;
  let fetchTotal = 0;
  let writtenTotal = 0;
  let skippedTotal = 0;

  console.log(
    `[backfill:spot-entry] concurrency=${opts.concurrency} paceMs=${opts.paceMs} chunkSize=${opts.chunkSize}`,
  );

  for (let i = 0; i < targets.length; i += opts.chunkSize) {
    const chunk = targets.slice(i, i + opts.chunkSize);
    const { patches, enrichedCount, fetchCount, skippedCount } =
      await enrichTradesSpotAtEntry({
        trades: chunk,
        coinbase,
        fetchConcurrency: opts.concurrency,
        candleCache,
      });

    enrichedTotal += enrichedCount;
    fetchTotal += fetchCount;
    skippedTotal += skippedCount;

    if (!opts.dryRun && patches.length > 0) {
      await updateTradesBatch(patches);
      writtenTotal += patches.length;
    }

    const done = Math.min(i + chunk.length, targets.length);
    console.log(
      `[backfill:spot-entry] progress ${done}/${targets.length} enriched=${enrichedCount} fetches=${fetchCount} patches=${patches.length}${opts.dryRun ? " (dry-run)" : ""}`,
    );
  }

  console.log(
    `[backfill:spot-entry] Done. enriched=${enrichedTotal} skipped=${skippedTotal} coinbaseFetches=${fetchTotal} cacheKeys=${candleCache.size} firestorePatches=${opts.dryRun ? 0 : writtenTotal}${opts.dryRun ? " (dry-run)" : ""}`,
  );
}

main().catch((err) => {
  console.error("[backfill:spot-entry] Failed:", err);
  process.exitCode = 1;
});

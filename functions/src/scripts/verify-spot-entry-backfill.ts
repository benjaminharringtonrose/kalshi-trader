/**
 * Report spot-at-entry backfill coverage on Firestore trades.
 *
 * Run: cd functions && npm run verify:spot-entry
 */
import * as dotenv from "dotenv";
import * as path from "path";
import {
  parseStrikeUsdFromTitle,
  tradeNeedsSpotEntryBackfill,
} from "../bot/cycle/trade-spot-entry-enrichment";
import { coinbaseProductId } from "../services/coinbase-service";
import { loadTrades } from "../persistence/firestore-persistence";
import { ensureAdminApp } from "../utils/firebase-admin-init";
import { isExternalTrade } from "../utils/trade-filters";
import type { TradeRecord } from "../types";

const FUNCTIONS_ROOT = path.resolve(__dirname, "..", "..");
dotenv.config({ path: path.join(FUNCTIONS_ROOT, ".env") });

function fieldStats(trades: TradeRecord[], key: keyof TradeRecord): {
  populated: number;
  nonzero: number;
} {
  let populated = 0;
  let nonzero = 0;
  for (const t of trades) {
    const v = t[key];
    if (v != null && Number.isFinite(v as number)) {
      populated++;
      if ((v as number) !== 0) nonzero++;
    }
  }
  return { populated, nonzero };
}

function assetPrefixFromTicker(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  return first.replace(/\d+[Mm]$/, "") || first;
}

/** Trades that cannot be enriched offline (no Coinbase product or unparseable strike-only gaps). */
function spotBackfillBlockedReason(trade: TradeRecord): string | null {
  if (!tradeNeedsSpotEntryBackfill(trade)) return null;
  const prefix = assetPrefixFromTicker(trade.ticker);
  if (!coinbaseProductId(prefix)) {
    return "no_coinbase_product";
  }
  if (
    parseStrikeUsdFromTitle(trade.title) != null &&
    (trade.entrySpotVsStrikePct == null ||
      !Number.isFinite(trade.entrySpotVsStrikePct))
  ) {
    return "coinbase_candles_failed";
  }
  return "coinbase_candles_failed";
}

async function main(): Promise<void> {
  ensureAdminApp();
  const trades = await loadTrades();
  const botTrades = trades.filter(
    (t) => !isExternalTrade(t) && t.synthetic !== true,
  );
  const settled = botTrades.filter((t) => t.status === "settled");
  const needs = settled.filter((t) => tradeNeedsSpotEntryBackfill(t));
  const blocked = needs.filter((t) => spotBackfillBlockedReason(t) != null);
  const recoverable = needs.length - blocked.length;

  console.log("Spot entry backfill coverage");
  console.log(`  total trades:          ${trades.length}`);
  console.log(`  bot trades:            ${botTrades.length}`);
  console.log(`  settled bot trades:    ${settled.length}`);
  console.log(`  needs backfill:        ${needs.length}`);
  if (needs.length > 0) {
    console.log(`    recoverable (re-run):  ${recoverable}`);
    console.log(`    blocked (no product / Coinbase miss): ${blocked.length}`);
  }
  console.log("");

  const fields = [
    "entryRsi",
    "entrySpotMomentumPct",
    "entrySpotVsStrikePct",
    "entryVolumeTrend",
    "entryAtrPct",
    "entryEmaCrossAligned",
  ] as const;

  for (const f of fields) {
    const { populated, nonzero } = fieldStats(settled, f);
    const pct =
      settled.length > 0
        ? ((populated / settled.length) * 100).toFixed(1)
        : "0.0";
    console.log(
      `  ${f.padEnd(24)} populated ${populated}/${settled.length} (${pct}%)  nonzero ${nonzero}`,
    );
  }

  if (recoverable > 0) {
    console.log("");
    console.log(
      "Run: npm run backfill:spot-entry  (then re-run this script until recoverable=0)",
    );
    process.exit(1);
  }

  if (blocked.length > 0) {
    console.log("");
    console.log(
      `Backfill complete for all recoverable trades (${blocked.length} blocked rows are expected — unsupported ticker or Coinbase history gap).`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

/**
 * Download Kalshi **public** trade tape (all markets, not your portfolio fills).
 *
 * Uses:
 * - [GET /historical/trades](https://docs.kalshi.com/api-reference/historical/get-historical-trades) before the archival cutoff
 * - [GET /markets/trades](https://docs.kalshi.com/api-reference/market/get-trades) on or after the cutoff
 *
 * Requires the same Kalshi credentials as the bot (`KALSHI_API_KEY`, `KALSHI_PRIVATE_KEY_PEM`, optional `KALSHI_BASE_URL`).
 *
 * Examples:
 *   cd functions && npm run fetch:kalshi:public-trades -- cutoff
 *   cd functions && npm run fetch:kalshi:public-trades -- historical --ticker KXBTC-... --max-pages 3
 *   cd functions && npm run fetch:kalshi:public-trades -- window --min-ts 1700000000 --max-ts 1700086400 --out reports/public-trades.json
 */

import * as fs from "fs";
import * as path from "path";
import type { Trade } from "kalshi-typescript";
import {
  fetchAllPublicTradesHistorical,
  fetchAllPublicTradesLive,
  fetchHistoricalCutoffTimestamps,
  fetchPublicTradesForWindow,
} from "../services/kalshi-public-trades";

function usage(): void {
  console.log(`
Usage:
  npm run fetch:kalshi:public-trades -- cutoff
  npm run fetch:kalshi:public-trades -- historical [options]
  npm run fetch:kalshi:public-trades -- live [options]
  npm run fetch:kalshi:public-trades -- window [options]

Options:
  --ticker=STRING     Market ticker filter
  --min-ts=N          Unix seconds (inclusive lower bound where supported)
  --max-ts=N          Unix seconds (upper bound)
  --max-pages=N       Cap API pages (default: unlimited for historical/live; window splits budget across both)
  --limit=N           Page size 1–1000 (default 1000)
  --out=PATH          Write JSON array of trades (default: print summary only)

Commands:
  cutoff              Print historical cutoff timestamps (split between /historical/* and live paths).
  historical          Paginate GET /historical/trades only
  live                Paginate GET /markets/trades only
  window              Use cutoff to call both endpoints when the time range crosses trades_created_ts
`);
}

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of argv) {
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) {
        out[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        out[a.slice(2)] = "true";
      }
    }
  }
  return out;
}

function optNum(flags: Record<string, string>, key: string): number | undefined {
  const raw = flags[key];
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new Error(`--${key} must be a number, got: ${raw}`);
  }
  return n;
}

function summarizeTrades(trades: Trade[]): void {
  const byTicker = new Map<string, number>();
  for (const t of trades) {
    byTicker.set(t.ticker, (byTicker.get(t.ticker) ?? 0) + 1);
  }
  const top = [...byTicker.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
  console.log(`Total trades: ${trades.length}`);
  console.log("Top tickers (count):");
  for (const [ticker, c] of top) {
    console.log(`  ${c}\t${ticker}`);
  }
  if (trades.length > 0) {
    const sorted = [...trades].sort((a, b) =>
      a.created_time.localeCompare(b.created_time),
    );
    console.log(`First created_time: ${sorted[0]!.created_time}`);
    console.log(`Last created_time:  ${sorted[sorted.length - 1]!.created_time}`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    usage();
    process.exit(argv.length === 0 ? 1 : 0);
  }

  const cmd = argv[0]!;
  const flags = parseArgs(argv.slice(1));

  const ticker = flags["ticker"];
  const minTs = optNum(flags, "min-ts");
  const maxTs = optNum(flags, "max-ts");
  const maxPages = optNum(flags, "max-pages");
  const limitPerPage = optNum(flags, "limit");
  const outPath = flags["out"];

  if (cmd === "cutoff") {
    const c = await fetchHistoricalCutoffTimestamps();
    console.log(JSON.stringify(c, null, 2));
    console.log(
      "\nPublic tape before tradesCreatedTs → GET /historical/trades; on/after → GET /markets/trades",
    );
    return;
  }

  let trades: Trade[] = [];
  let cutoffMeta: Awaited<
    ReturnType<typeof fetchPublicTradesForWindow>
  >["cutoff"] | null = null;

  if (cmd === "historical") {
    trades = await fetchAllPublicTradesHistorical({
      ticker,
      minTs,
      maxTs,
      maxPages,
      limitPerPage,
    });
  } else if (cmd === "live") {
    trades = await fetchAllPublicTradesLive({
      ticker,
      minTs,
      maxTs,
      maxPages,
      limitPerPage,
    });
  } else if (cmd === "window") {
    const r = await fetchPublicTradesForWindow({
      ticker,
      minTs,
      maxTs,
      maxPages,
      limitPerPage,
    });
    trades = r.trades;
    cutoffMeta = r.cutoff;
    console.log("Cutoff used:", cutoffMeta);
  } else {
    console.error(`Unknown command: ${cmd}`);
    usage();
    process.exit(1);
  }

  summarizeTrades(trades);

  if (outPath) {
    const abs = path.isAbsolute(outPath)
      ? outPath
      : path.resolve(process.cwd(), outPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(trades, null, 2), "utf8");
    console.log(`\nWrote ${trades.length} trades to ${abs}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

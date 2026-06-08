import type { Trade } from "kalshi-typescript";
import { getHistoricalApi, getMarketApi } from "./kalshi-service";
import { createLogger } from "../utils/logger";

const log = createLogger("kalshi-public-trades");

/** Kalshi [historical cutoff](https://docs.kalshi.com/api-reference/historical/get-historical-cutoff-timestamps) (Unix seconds). */
export interface KalshiHistoricalCutoff {
  marketSettledTs: number;
  tradesCreatedTs: number;
  ordersUpdatedTs: number;
}

export interface FetchPublicTradesOptions {
  /** Filter to one market ticker. */
  ticker?: string;
  /** Inclusive lower bound on trade `created_time` (Unix seconds). */
  minTs?: number;
  /** Exclusive or inclusive upper bound per API (Unix seconds). */
  maxTs?: number;
  /** Page size 1–1000; default 1000. */
  limitPerPage?: number;
  /** Safety valve: stop after this many API pages. */
  maxPages?: number;
}

function normalizeCursor(
  cursor: string | null | undefined,
): string | undefined {
  if (cursor == null || cursor === "") return undefined;
  return cursor;
}

function parseCutoffField(raw: string): number {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Boundary between live and historical tiers for time-series data.
 * Use `tradesCreatedTs` when splitting public tape: older → `getTradesHistorical`, newer → `getTrades`.
 */
export async function fetchHistoricalCutoffTimestamps(): Promise<KalshiHistoricalCutoff> {
  const resp = await getHistoricalApi().getHistoricalCutoff();
  const d = resp.data;
  return {
    marketSettledTs: parseCutoffField(String(d.market_settled_ts)),
    tradesCreatedTs: parseCutoffField(String(d.trades_created_ts)),
    ordersUpdatedTs: parseCutoffField(String(d.orders_updated_ts)),
  };
}

/**
 * Paginates [GET /historical/trades](https://docs.kalshi.com/api-reference/historical/get-historical-trades)
 * (fills before the historical trades cutoff).
 */
export async function fetchAllPublicTradesHistorical(
  options: FetchPublicTradesOptions = {},
): Promise<Trade[]> {
  const limit = Math.min(1000, Math.max(1, options.limitPerPage ?? 1000));
  const out: Trade[] = [];
  let cursor: string | undefined;
  let pages = 0;

  do {
    if (options.maxPages !== undefined && pages >= options.maxPages) {
      log.info("fetchAllPublicTradesHistorical: maxPages reached", {
        pages,
        rows: out.length,
      });
      break;
    }
    const resp = await getHistoricalApi().getTradesHistorical(
      options.ticker,
      options.minTs,
      options.maxTs,
      limit,
      cursor,
    );
    const batch = resp.data.trades ?? [];
    out.push(...batch);
    cursor = normalizeCursor(resp.data.cursor);
    pages++;
  } while (cursor);

  return out;
}

/**
 * Paginates [GET /markets/trades](https://docs.kalshi.com/api-reference/market/get-trades)
 * (recent public tape after the historical cutoff).
 */
export async function fetchAllPublicTradesLive(
  options: FetchPublicTradesOptions = {},
): Promise<Trade[]> {
  const limit = Math.min(1000, Math.max(1, options.limitPerPage ?? 1000));
  const out: Trade[] = [];
  let cursor: string | undefined;
  let pages = 0;

  do {
    if (options.maxPages !== undefined && pages >= options.maxPages) {
      log.info("fetchAllPublicTradesLive: maxPages reached", {
        pages,
        rows: out.length,
      });
      break;
    }
    const resp = await getMarketApi().getTrades(
      limit,
      cursor,
      options.ticker,
      options.minTs,
      options.maxTs,
    );
    const batch = resp.data.trades ?? [];
    out.push(...batch);
    cursor = normalizeCursor(resp.data.cursor);
    pages++;
  } while (cursor);

  return out;
}

/**
 * Fetches public trades for `[minTs, maxTs]` by calling historical and/or live endpoints
 * split at `tradesCreatedTs` from the cutoff API (see Kalshi [historical data](https://docs.kalshi.com/getting_started/historical_data)).
 *
 * Open-ended ranges (`minTs` and/or `maxTs` omitted) can return very large result sets.
 */
export async function fetchPublicTradesForWindow(args: {
  ticker?: string;
  minTs?: number;
  maxTs?: number;
  limitPerPage?: number;
  maxPages?: number;
}): Promise<{ trades: Trade[]; cutoff: KalshiHistoricalCutoff }> {
  const cutoff = await fetchHistoricalCutoffTimestamps();
  const S = cutoff.tradesCreatedTs;
  const { ticker, minTs, maxTs, limitPerPage, maxPages } = args;

  if (!Number.isFinite(S) || S < 2) {
    log.warn(
      "Invalid or missing tradesCreatedTs from cutoff; using live trades only",
      {
        tradesCreatedTs: S,
      },
    );
    const trades = await fetchAllPublicTradesLive({
      ticker,
      minTs,
      maxTs,
      limitPerPage,
      maxPages,
    });
    trades.sort((a, b) => a.created_time.localeCompare(b.created_time));
    return { trades, cutoff };
  }

  const trades: Trade[] = [];
  const maxPagesHalf =
    maxPages !== undefined ? Math.max(1, Math.floor(maxPages / 2)) : undefined;

  // Historical tape: fills before archival cutoff → GET /historical/trades
  if (!(minTs !== undefined && minTs >= S)) {
    const hMin = minTs;
    const hMax = maxTs !== undefined ? Math.min(maxTs, S - 1) : S - 1;
    if (hMin === undefined || hMin <= hMax) {
      trades.push(
        ...(await fetchAllPublicTradesHistorical({
          ticker,
          minTs: hMin,
          maxTs: hMax,
          limitPerPage,
          maxPages: maxPagesHalf ?? maxPages,
        })),
      );
    }
  }

  // Live tape: GET /markets/trades
  if (!(maxTs !== undefined && maxTs < S)) {
    const lMin = minTs !== undefined ? Math.max(minTs, S) : S;
    const lMax = maxTs;
    if (lMax === undefined || lMin <= lMax) {
      trades.push(
        ...(await fetchAllPublicTradesLive({
          ticker,
          minTs: lMin,
          maxTs: lMax,
          limitPerPage,
          maxPages: maxPagesHalf ?? maxPages,
        })),
      );
    }
  }

  trades.sort((a, b) => a.created_time.localeCompare(b.created_time));
  return { trades, cutoff };
}

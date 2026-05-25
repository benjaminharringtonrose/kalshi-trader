import type { Market } from "kalshi-typescript";
import { getHistoricalApi, getMarketApi } from "./kalshi-client";
import { validateGetMarketResponse } from "./kalshi-response-validation";
import {
  isRateLimitedError,
  throttleKalshiRest,
  withRateLimitRetries,
} from "./kalshi-rate-limit";
import { createLogger } from "../utils/logger";

const log = createLogger("kalshi-market-lookup");

const marketResultCache = new Map<string, Promise<Market>>();

/**
 * True when the market has a final yes/no result (Kalshi may move settled contracts
 * to the historical DB — see GET /historical/markets/{ticker}).
 *
 * Narrows `result` to a literal `"yes" | "no"` so callers don't need a second
 * cast at the call site.
 */
export function marketHasBinaryOutcome<
  M extends { status?: string; result?: string | null },
>(m: M): m is M & { result: "yes" | "no" } {
  const settled =
    m.status === "finalized" ||
    m.status === "determined" ||
    (m.result !== undefined && m.result !== null && m.result !== "");
  const r = m.result;
  return settled && (r === "yes" || r === "no");
}

async function fetchLiveMarket(ticker: string): Promise<Market | undefined> {
  try {
    const resp = await withRateLimitRetries(
      "getMarket",
      () =>
        throttleKalshiRest(() => getMarketApi().getMarket(ticker)),
    );
    return validateGetMarketResponse(resp.data).market;
  } catch (err) {
    if (isRateLimitedError(err)) throw err;
    log.debug("Live getMarket failed; will try historical", {
      ticker,
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
}

async function fetchHistoricalMarket(ticker: string): Promise<Market> {
  const h = await withRateLimitRetries(
    "getHistoricalMarket",
    () =>
      throttleKalshiRest(() => getHistoricalApi().getHistoricalMarket(ticker)),
  );
  return validateGetMarketResponse(h.data).market;
}

async function getMarketLiveOrHistoricalUncached(ticker: string): Promise<Market> {
  const live = await fetchLiveMarket(ticker);

  if (live && marketHasBinaryOutcome(live)) {
    return live;
  }

  try {
    const historical = await fetchHistoricalMarket(ticker);
    if (marketHasBinaryOutcome(historical)) {
      return historical;
    }
    if (live) return live;
    return historical;
  } catch (err) {
    if (live) return live;
    log.warn("Historical getMarket failed", {
      ticker,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

/**
 * Prefer live `GET /markets/{ticker}`; if settlement data is only in the archive
 * (or live request fails), use `GET /historical/markets/{ticker}`.
 *
 * Requests are throttled and retried on 429. Concurrent calls for the same ticker
 * share one in-flight promise. Only finalized yes/no markets are cached (open markets
 * must be re-fetched so settlement detection can run later in the same process).
 */
export function getMarketLiveOrHistorical(ticker: string): Promise<Market> {
  const key = ticker.trim();
  const existing = marketResultCache.get(key);
  if (existing) return existing;

  const p = getMarketLiveOrHistoricalUncached(key)
    .then((market) => {
      if (marketHasBinaryOutcome(market)) {
        marketResultCache.set(key, Promise.resolve(market));
      } else {
        marketResultCache.delete(key);
      }
      return market;
    })
    .catch((err) => {
      marketResultCache.delete(key);
      throw err;
    });
  marketResultCache.set(key, p);
  return p;
}

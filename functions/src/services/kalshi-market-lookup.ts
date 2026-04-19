import type { Market } from "kalshi-typescript";
import { getHistoricalApi, getMarketApi } from "./kalshi-client";
import { validateGetMarketResponse } from "./kalshi-response-validation";
import { createLogger } from "../utils/logger";

const log = createLogger("kalshi-market-lookup");

/**
 * True when the market has a final yes/no result (Kalshi may move settled contracts
 * to the historical DB — see GET /historical/markets/{ticker}).
 */
export function marketHasBinaryOutcome(m: Market): boolean {
  const settled =
    m.status === "finalized" ||
    m.status === "determined" ||
    (m.result !== undefined && m.result !== null && m.result !== "");
  const r = m.result;
  return settled && (r === "yes" || r === "no");
}

/**
 * Prefer live `GET /markets/{ticker}`; if settlement data is only in the archive
 * (or live request fails), use `GET /historical/markets/{ticker}`.
 */
export async function getMarketLiveOrHistorical(ticker: string): Promise<Market> {
  let live: Market | undefined;
  try {
    const resp = await getMarketApi().getMarket(ticker);
    live = validateGetMarketResponse(resp.data).market;
  } catch (err) {
    log.debug("Live getMarket failed; will try historical", {
      ticker,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  if (live && marketHasBinaryOutcome(live)) {
    return live;
  }

  try {
    const h = await getHistoricalApi().getHistoricalMarket(ticker);
    const historical = validateGetMarketResponse(h.data).market;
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

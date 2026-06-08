import type { Market } from "kalshi-typescript";
import { getMarketApi } from "../../services/kalshi-service";
import { config } from "../../config";
import {
  validateGetMarketOrderbookResponse,
  validateGetMarketsResponse,
} from "../../services/kalshi-response-validation";
import { createLogger } from "../../utils/logger";
import type { ParsedOrderbook, OrderbookLevel } from "../../types";

const log = createLogger("scanner");

const CRYPTO_DAILY_EVENT_PREFIXES = [
  "KXBTCD-",
  "KXETHD-",
  "KXSOLD-",
  "KXDOGED-",
  "KXSHIBAD-",
] as const;

export function intradayCryptoEventTickerAllowed(eventTicker: string): boolean {
  const et = eventTicker ?? "";
  if (et.includes("15M")) return true;
  if (config.markets.crypto15mOnly) return false;
  if (CRYPTO_DAILY_EVENT_PREFIXES.some((p) => et.startsWith(p))) return false;
  return true;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitedError(err: unknown): boolean {
  if (err && typeof err === "object" && "response" in err) {
    const status = (err as { response?: { status?: number } }).response?.status;
    if (status === 429) return true;
  }
  if (err instanceof Error && err.message.includes("429")) return true;
  return false;
}

function retryAfterMsFromError(err: unknown): number | null {
  if (!err || typeof err !== "object" || !("response" in err)) return null;
  const headers = (err as { response?: { headers?: Record<string, unknown> } })
    .response?.headers;
  if (!headers) return null;
  const raw =
    headers["retry-after"] ?? headers["Retry-After"] ?? headers["retry_after"];
  if (raw === undefined || raw === null) return null;
  const sec = parseInt(String(raw), 10);
  if (Number.isNaN(sec) || sec < 0) return null;
  return sec * 1000;
}

function createOrderbookThrottle(minIntervalMs: number) {
  let nextSlot = 0;
  return async function throttle<T>(fn: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const wait = Math.max(0, nextSlot - now);
    if (wait > 0) await sleep(wait);
    const out = await fn();
    nextSlot = Date.now() + minIntervalMs;
    return out;
  };
}

export function marketMatchesCryptoFilter(market: Market): boolean {
  if (!config.markets.cryptoOnly) return true;
  const { event_ticker: eventTicker, ticker } = market;
  if (
    config.markets.cryptoExcludeEventPrefixes.some(
      (prefix) => eventTicker.startsWith(prefix) || ticker.startsWith(prefix),
    )
  ) {
    return false;
  }
  if (
    config.markets.cryptoExcludeTickerPrefixes.some(
      (prefix) => eventTicker.startsWith(prefix) || ticker.startsWith(prefix),
    )
  ) {
    return false;
  }
  if (
    !config.markets.cryptoEventPrefixes.some(
      (prefix) => eventTicker.startsWith(prefix) || ticker.startsWith(prefix),
    )
  ) {
    return false;
  }
  if (
    config.markets.cryptoIntradayOnly &&
    !intradayCryptoEventTickerAllowed(eventTicker)
  ) {
    return false;
  }
  return true;
}

export interface MarketCandidate {
  market: Market;
  orderbook: ParsedOrderbook;
}

export function parseOrderbook(
  yesDollars: string[][],
  noDollars: string[][],
): ParsedOrderbook {
  const parse = (arr: string[][]): OrderbookLevel[] =>
    arr.map(([priceStr, countStr]) => ({
      price: parseFloat(priceStr!),
      count: parseFloat(countStr!),
    }));

  const yesBids = parse(yesDollars);
  const noBids = parse(noDollars);

  return {
    yesBids,
    noBids,
    bestYesBid: yesBids.length > 0 ? yesBids[yesBids.length - 1]! : null,
    bestNoBid: noBids.length > 0 ? noBids[noBids.length - 1]! : null,
  };
}

export function marketCloseUnixSec(m: Market): number {
  return Math.floor(new Date(m.close_time).getTime() / 1000);
}

export function marketEligibleForNewEntriesAfterOpen(
  openTimeIso: string | undefined,
  nowMs: number,
  minMinutesAfterOpen: number,
): boolean {
  if (minMinutesAfterOpen <= 0) return true;
  if (!openTimeIso?.trim()) return true;
  const openMs = new Date(openTimeIso).getTime();
  if (Number.isNaN(openMs)) return true;
  return nowMs >= openMs + minMinutesAfterOpen * 60_000;
}

export function marketEligibleForTrading(
  market: Market,
  nowMs: number,
): boolean {
  return marketEligibleForNewEntriesAfterOpen(
    market.open_time,
    nowMs,
    config.signal.minMinutesAfterOpen,
  );
}

export function yesMidFromMarket(m: Market): number | null {
  const bid = parseFloat(m.yes_bid_dollars);
  const ask = parseFloat(m.yes_ask_dollars);
  if (
    !Number.isNaN(bid) &&
    !Number.isNaN(ask) &&
    ask > 0 &&
    bid > 0 &&
    ask >= bid
  ) {
    return (bid + ask) / 2;
  }
  const last = parseFloat(m.last_price_dollars);
  if (!Number.isNaN(last) && last > 0) return last;
  return null;
}

export function coinFlipMatchesMid(
  mid: number | null,
  maxDeviation: number,
): boolean {
  if (maxDeviation <= 0) return true;
  if (mid === null) return false;
  return Math.abs(mid - 0.5) <= maxDeviation + 1e-9;
}

function expandCryptoSeriesTickers(): string[] {
  const explicit = config.markets.cryptoSeriesTickers;
  if (explicit.length > 0) return [...new Set(explicit)];
  const out = new Set<string>();
  for (const p of config.markets.cryptoEventPrefixes) {
    out.add(p);
    if (!p.includes("15M")) out.add(`${p}15M`);
  }
  return [...out];
}

function applyCloseTimeWindowFilter(
  allMarkets: Market[],
  nowSec: number,
): Market[] {
  const minHorizonMin = config.signal.shortTermMinCloseMinutes;
  /** When > 0, drop markets that settle sooner than this many minutes from now. */
  const minCloseSec = minHorizonMin > 0 ? nowSec + minHorizonMin * 60 : null;
  const maxCloseSec = nowSec + config.signal.shortTermMaxCloseHours * 3600;

  return allMarkets.filter((m) => {
    const t = marketCloseUnixSec(m);
    if (minCloseSec !== null && t < minCloseSec) return false;
    if (maxCloseSec !== undefined && t > maxCloseSec) return false;
    return true;
  });
}

async function fetchMarketsOpenPage(params: {
  seriesTicker?: string;
  tickers?: string;
  cursor?: string;
}): Promise<{ markets: Market[]; cursor?: string }> {
  const resp = await getMarketApi().getMarkets(
    1000,
    params.cursor,
    undefined,
    params.seriesTicker,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    "open",
    params.tickers,
    undefined,
  );
  const page = validateGetMarketsResponse(resp.data);
  return { markets: page.markets, cursor: page.cursor || undefined };
}

async function fetchAllOpenMarketsPages(params: {
  seriesTicker?: string;
  tickers?: string;
}): Promise<Market[]> {
  const out: Market[] = [];
  let cursor: string | undefined;
  do {
    const { markets, cursor: next } = await fetchMarketsOpenPage({
      ...params,
      cursor,
    });
    out.push(...markets);
    cursor = next;
  } while (cursor);
  return out;
}

async function fetchOpenMarketsBySeriesCrypto(): Promise<Market[]> {
  const seriesList = expandCryptoSeriesTickers();
  const byTicker = new Map<string, Market>();
  for (const seriesTicker of seriesList) {
    const markets = await fetchAllOpenMarketsPages({ seriesTicker });
    for (const m of markets) {
      if (marketMatchesCryptoFilter(m)) {
        byTicker.set(m.ticker, m);
      }
    }
  }
  return [...byTicker.values()];
}

async function fetchOpenMarketsPaginatedGlobalOpen(): Promise<Market[]> {
  const allMarkets: Market[] = [];
  let cursor: string | undefined;
  do {
    const { markets, cursor: next } = await fetchMarketsOpenPage({ cursor });
    const pageMarkets = config.markets.cryptoOnly
      ? markets.filter(marketMatchesCryptoFilter)
      : markets;
    allMarkets.push(...pageMarkets);
    cursor = next;
  } while (cursor);
  return allMarkets;
}

export async function fetchOpenMarkets(): Promise<Market[]> {
  const nowSec = Math.floor(Date.now() / 1000);
  let raw: Market[];
  if (config.markets.cryptoOnly && config.markets.cryptoUseSeriesMarketFetch) {
    raw = await fetchOpenMarketsBySeriesCrypto();
  } else {
    raw = await fetchOpenMarketsPaginatedGlobalOpen();
  }
  const windowed = applyCloseTimeWindowFilter(raw, nowSec);
  log.info(`Open markets after filters: ${windowed.length}`);
  return windowed;
}

export function marketContractVolume(m: Market): number {
  return parseFloat(m.volume_fp || "0");
}

function minContractVolumeForMarket(m: Market): number {
  const v15 = config.signal.minVolume15m;
  const et = m.event_ticker ?? "";
  if (v15 !== undefined) {
    const intraday =
      config.markets.cryptoIntradayOnly &&
      et !== "" &&
      intradayCryptoEventTickerAllowed(et);
    if (intraday || et.includes("15M")) return v15;
  }
  return config.signal.minVolume;
}

export function filterCandidates(markets: Market[]): Market[] {
  return markets.filter((m) => {
    if (m.market_type !== "binary") return false;
    const contracts = marketContractVolume(m);
    if (contracts < minContractVolumeForMarket(m)) return false;
    if (
      !coinFlipMatchesMid(
        yesMidFromMarket(m),
        config.signal.coinFlipMaxMidDeviation,
      )
    ) {
      return false;
    }
    return true;
  });
}

export function filterMomentumListing(markets: Market[]): Market[] {
  const minV = config.momentum.minListingVolume;
  return markets.filter((m) => {
    if (m.market_type !== "binary") return false;
    if (minV > 0 && marketContractVolume(m) < minV) return false;
    return true;
  });
}

export function tradeableMarketsForActiveStrategies(
  markets: Market[],
): Market[] {
  return config.momentum.useLooseListingFilter
    ? filterMomentumListing(markets)
    : filterCandidates(markets);
}

export async function fetchOrderbook(ticker: string): Promise<ParsedOrderbook> {
  const resp = await getMarketApi().getMarketOrderbook(ticker, 0);
  const validated = validateGetMarketOrderbookResponse(resp.data);
  const ob = validated.orderbook_fp;
  return parseOrderbook(ob.yes_dollars, ob.no_dollars);
}

export async function fetchOrderbookWithRetry(
  ticker: string,
): Promise<ParsedOrderbook> {
  const { maxRetries, retryBaseMs } = config.orderbook;
  let delay = retryBaseMs;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fetchOrderbook(ticker);
    } catch (err) {
      if (!isRateLimitedError(err)) throw err;
      if (attempt >= maxRetries) {
        log.error("Orderbook still rate-limited after retries", {
          ticker,
          attempts: maxRetries,
        });
        throw err;
      }
      const fromHeader = retryAfterMsFromError(err);
      const waitMs = Math.max(delay, fromHeader ?? 0);
      log.warn("Orderbook 429, backing off", { ticker, attempt, waitMs });
      await sleep(waitMs);
      delay = Math.min(delay * 2, 30_000);
    }
  }

  throw new Error(`Unreachable: orderbook retries exhausted for ${ticker}`);
}

export async function fetchOrderbooksForMarkets(
  markets: Market[],
): Promise<MarketCandidate[]> {
  const candidates: MarketCandidate[] = [];
  const throttle = createOrderbookThrottle(config.orderbook.minIntervalMs);

  for (const m of markets) {
    try {
      const orderbook = await throttle(() => fetchOrderbookWithRetry(m.ticker));
      candidates.push({ market: m, orderbook });
    } catch (err) {
      log.warn("Failed to fetch orderbook", {
        ticker: m.ticker,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return candidates;
}

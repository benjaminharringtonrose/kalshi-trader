import type { Market } from "kalshi-typescript";
import { getHistoricalApi, getMarketApi } from "./kalshi-service";
import { validateGetMarketsResponse } from "./kalshi-response-validation";
import { createLogger } from "../utils/logger";

const log = createLogger("kalshi-settled-markets-harvest");

/** Keep in sync with `scanner.ts` `CRYPTO_DAILY_EVENT_PREFIXES`. */
const CRYPTO_DAILY_EVENT_PREFIXES = [
  "KXBTCD-",
  "KXETHD-",
  "KXSOLD-",
  "KXDOGED-",
  "KXSHIBAD-",
] as const;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function optionalCommaList(key: string, fallback: string[]): string[] {
  const raw = process.env[key];
  if (!raw?.trim()) return fallback;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function optionalBool(key: string, fallback: boolean): boolean {
  const raw = process.env[key];
  if (!raw) return fallback;
  return raw.toLowerCase() === "true" || raw === "1";
}

/**
 * Market-universe env slice matching `config.markets` defaults, without loading full `config`
 * (which requires `KALSHI_API_KEY` and other bot secrets on first access).
 */
export type HarvestCryptoMarketsEnv = {
  cryptoOnly: boolean;
  cryptoExcludeEventPrefixes: string[];
  cryptoExcludeTickerPrefixes: string[];
  cryptoEventPrefixes: string[];
  cryptoSeriesTickers: string[];
  cryptoIntradayOnly: boolean;
  crypto15mOnly: boolean;
};

export function loadHarvestCryptoMarketsEnvFromProcessEnv(): HarvestCryptoMarketsEnv {
  return {
    cryptoOnly: optionalBool("CRYPTO_ONLY", true),
    cryptoExcludeEventPrefixes: optionalCommaList(
      "CRYPTO_EXCLUDE_EVENT_PREFIXES",
      ["KXSOLAR"],
    ),
    cryptoExcludeTickerPrefixes: optionalCommaList(
      "CRYPTO_EXCLUDE_TICKER_PREFIXES",
      [],
    ),
    cryptoEventPrefixes: optionalCommaList("CRYPTO_EVENT_PREFIXES", [
      "KXBTC",
      "KXSOL",
      "KXXRP",
      "KXBNB",
      "KXETH",
      "KXDOGE",
    ]),
    cryptoSeriesTickers: optionalCommaList("CRYPTO_SERIES_TICKERS", []),
    cryptoIntradayOnly: optionalBool("CRYPTO_INTRADAY_ONLY", true),
    crypto15mOnly: optionalBool("CRYPTO_15M_ONLY", true),
  };
}

let _cachedHarvestEnv: HarvestCryptoMarketsEnv | null = null;

function harvestCryptoMarketsEnv(): HarvestCryptoMarketsEnv {
  if (!_cachedHarvestEnv) {
    _cachedHarvestEnv = loadHarvestCryptoMarketsEnvFromProcessEnv();
  }
  return _cachedHarvestEnv;
}

function intradayCryptoEventTickerAllowedForHarvest(
  eventTicker: string,
  crypto15mOnly: boolean,
): boolean {
  const et = eventTicker ?? "";
  if (et.includes("15M")) return true;
  if (crypto15mOnly) return false;
  if (CRYPTO_DAILY_EVENT_PREFIXES.some((p) => et.startsWith(p))) return false;
  return true;
}

/** Same rules as `marketMatchesCryptoFilter` but uses harvest env only (no `config` proxy). */
export function marketMatchesHarvestCryptoFilter(
  market: Market,
  env: HarvestCryptoMarketsEnv,
): boolean {
  if (!env.cryptoOnly) return true;
  const { event_ticker: eventTicker, ticker } = market;
  if (
    env.cryptoExcludeEventPrefixes.some(
      (prefix) => eventTicker.startsWith(prefix) || ticker.startsWith(prefix),
    )
  ) {
    return false;
  }
  if (
    env.cryptoExcludeTickerPrefixes.some(
      (prefix) => eventTicker.startsWith(prefix) || ticker.startsWith(prefix),
    )
  ) {
    return false;
  }
  if (
    !env.cryptoEventPrefixes.some(
      (prefix) => eventTicker.startsWith(prefix) || ticker.startsWith(prefix),
    )
  ) {
    return false;
  }
  if (
    env.cryptoIntradayOnly &&
    !intradayCryptoEventTickerAllowedForHarvest(eventTicker, env.crypto15mOnly)
  ) {
    return false;
  }
  return true;
}

function expandSeriesTickersFromEnv(e: HarvestCryptoMarketsEnv): string[] {
  const explicit = e.cryptoSeriesTickers;
  if (explicit.length > 0) return [...new Set(explicit)];
  const out = new Set<string>();
  for (const p of e.cryptoEventPrefixes) {
    out.add(p);
    if (!p.includes("15M")) out.add(`${p}15M`);
  }
  return [...out];
}

/** Same series list as crypto open-market fetch when `CRYPTO_SERIES_TICKERS` is unset. */
export function expandCryptoSeriesTickersForHarvest(): string[] {
  return expandSeriesTickersFromEnv(harvestCryptoMarketsEnv());
}

async function fetchSettledMarketsPage(params: {
  seriesTicker?: string;
  cursor?: string;
  minSettledTs?: number;
  maxSettledTs?: number;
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
    params.minSettledTs,
    params.maxSettledTs,
    "settled",
    undefined,
    undefined,
  );
  const page = validateGetMarketsResponse(resp.data);
  return { markets: page.markets, cursor: page.cursor || undefined };
}

/**
 * Paginate live `GET /markets` with `status=settled` per crypto series (matches bot universe).
 */
export async function harvestLiveSettledCryptoMarkets(args: {
  minSettledTs?: number;
  maxSettledTs?: number;
  throttleMs?: number;
}): Promise<Market[]> {
  const throttleMs = args.throttleMs ?? 150;
  const env = harvestCryptoMarketsEnv();
  const seriesList = expandSeriesTickersFromEnv(env);
  const byTicker = new Map<string, Market>();

  for (const seriesTicker of seriesList) {
    let cursor: string | undefined;
    do {
      if (throttleMs > 0) await sleep(throttleMs);
      const { markets, cursor: next } = await fetchSettledMarketsPage({
        seriesTicker,
        cursor,
        minSettledTs: args.minSettledTs,
        maxSettledTs: args.maxSettledTs,
      });
      for (const m of markets) {
        if (marketMatchesHarvestCryptoFilter(m, env)) {
          byTicker.set(m.ticker, m);
        }
      }
      cursor = next;
    } while (cursor);
  }

  const out = [...byTicker.values()];
  log.info("harvestLiveSettledCryptoMarkets done", {
    seriesCount: seriesList.length,
    uniqueTickers: out.length,
  });
  return out;
}

/**
 * Paginate `GET /historical/markets` and keep crypto-filtered markets (client-side filter).
 * **Expensive** if `maxPages` is large — cap by default in the CLI.
 */
export async function harvestHistoricalCryptoMarkets(args: {
  maxPages?: number;
  throttleMs?: number;
}): Promise<Market[]> {
  const maxPages = args.maxPages ?? 20;
  const throttleMs = args.throttleMs ?? 200;
  const env = harvestCryptoMarketsEnv();
  const byTicker = new Map<string, Market>();
  let cursor: string | undefined;
  let pages = 0;

  do {
    if (pages >= maxPages) break;
    if (throttleMs > 0) await sleep(throttleMs);
    const resp = await getHistoricalApi().getHistoricalMarkets(
      1000,
      cursor,
      undefined,
      undefined,
      undefined,
    );
    const data = resp.data;
    for (const m of data.markets ?? []) {
      if (marketMatchesHarvestCryptoFilter(m, env)) {
        byTicker.set(m.ticker, m);
      }
    }
    const next = data.cursor?.trim() ? data.cursor : undefined;
    cursor = next;
    pages++;
  } while (cursor);

  const out = [...byTicker.values()];
  log.info("harvestHistoricalCryptoMarkets done", {
    pages,
    uniqueTickers: out.length,
  });
  return out;
}

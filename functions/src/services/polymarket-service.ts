/**
 * Polymarket cross-check: public Gamma market list + public CLOB order books.
 * `POLY_MARKET_API_*` / passphrase are loaded for future L2-authenticated calls;
 * matching and prices do not require them today (see https://docs.polymarket.com/quickstart ).
 */
import { config } from "../config";
import { createLogger } from "../utils/logger";
import type { PolymarketSnapshot } from "../types";
import type { MarketCandidate } from "../bot/scanner";

const log = createLogger("polymarket");

const GAMMA_API = "https://gamma-api.polymarket.com";
const CLOB_API = "https://clob.polymarket.com";

/** Kalshi crypto series prefix → keywords to match Polymarket `question` / `slug` (lowercase). */
export const KALSHI_PREFIX_TO_POLY_KEYWORDS: Record<string, string[]> = {
  KXBTC: ["bitcoin", "btc"],
  KXETH: ["ethereum", "eth"],
  KXSOL: ["solana", "sol"],
  KXXRP: ["xrp", "ripple"],
  KXDOGE: ["dogecoin", "doge"],
  KXLTC: ["litecoin", "ltc"],
  KXADA: ["cardano", "ada"],
  KXLINK: ["chainlink", "link"],
  KXAVAX: ["avalanche", "avax"],
  KXDOT: ["polkadot", "dot"],
  KXSHIB: ["shiba", "shib"],
  KXBNB: ["bnb", "binance"],
  KXHYPE: ["hyperliquid", "hype"],
  KXTON: ["ton"],
  KXTRX: ["tron", "trx"],
  KXBCH: ["bitcoin cash", "bch"],
  KXCRYPTO: ["bitcoin", "ethereum", "crypto"],
};

interface GammaMarketRaw {
  id?: string;
  question?: string;
  slug?: string;
  conditionId?: string;
  endDate?: string;
  active?: boolean;
  closed?: boolean;
  restricted?: boolean;
  acceptingOrders?: boolean;
  liquidity?: string;
  liquidityNum?: number;
  clobTokenIds?: string;
  outcomePrices?: string;
  groupItemTitle?: string;
}

function parseJsonArrayString(s: string | undefined): string[] {
  if (!s || typeof s !== "string") return [];
  try {
    const j = JSON.parse(s) as unknown;
    return Array.isArray(j) ? j.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

function parseOutcomeYesPrice(raw: GammaMarketRaw): number | null {
  const arr = parseJsonArrayString(raw.outcomePrices);
  if (arr.length < 1) return null;
  const p = parseFloat(arr[0]!);
  return Number.isFinite(p) && p > 0 && p < 1 ? p : null;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9$]+/)
    .map((t) => t.replace(/^\$+/, ""))
    .filter((t) => t.length >= 2);
}

function keywordHits(haystack: string, keywords: Set<string>): number {
  let n = 0;
  for (const kw of keywords) {
    if (kw.length >= 2 && haystack.includes(kw)) n++;
  }
  return n;
}

async function fetchGammaMarketsPage(
  limit: number,
  offset: number,
): Promise<GammaMarketRaw[]> {
  const url = `${GAMMA_API}/markets?active=true&closed=false&limit=${limit}&offset=${offset}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Gamma markets ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? (data as GammaMarketRaw[]) : [];
}

/** Best bid / best ask from Polymarket CLOB book (public). */
async function clobMidFromBook(tokenId: string): Promise<number | null> {
  const url = `${CLOB_API}/book?token_id=${encodeURIComponent(tokenId)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const j = (await res.json()) as {
    bids?: { price: string }[];
    asks?: { price: string }[];
  };
  const bids = j.bids ?? [];
  const asks = j.asks ?? [];
  if (bids.length === 0 || asks.length === 0) return null;
  const bestBid = Math.max(...bids.map((b) => parseFloat(b.price)));
  const bestAsk = Math.min(...asks.map((a) => parseFloat(a.price)));
  if (!Number.isFinite(bestBid) || !Number.isFinite(bestAsk) || bestAsk <= bestBid) {
    return null;
  }
  return (bestBid + bestAsk) / 2;
}

function assetPrefixFromTicker(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  return first.replace(/\d+[Mm]$/, "") || first;
}

export class PolymarketService {
  private lastBookFetchMs = 0;
  private readonly bookMinIntervalMs: number;

  constructor(bookMinIntervalMs = 80) {
    this.bookMinIntervalMs = bookMinIntervalMs;
  }

  private async throttleBook(): Promise<void> {
    const now = Date.now();
    const wait = this.lastBookFetchMs + this.bookMinIntervalMs - now;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastBookFetchMs = Date.now();
  }

  /**
   * Pull active Gamma markets, match to Kalshi candidates by asset keywords + close-time proximity,
   * then refresh YES probability from public CLOB mid when token ids exist (fallback: Gamma outcomePrices).
   */
  async buildPolymarketMap(
    candidates: MarketCandidate[],
  ): Promise<Map<string, PolymarketSnapshot>> {
    const out = new Map<string, PolymarketSnapshot>();
    if (candidates.length === 0) {
      log.info("Polymarket fetch skipped (no candidates)");
      return out;
    }

    const t0 = Date.now();
    const maxMarkets = config.polymarket.gammaMaxMarkets;
    log.info("Polymarket fetch start", {
      candidates: candidates.length,
      gammaMaxMarkets: maxMarkets,
      preferClobMid: config.polymarket.preferClobMid,
    });
    const pageSize = Math.min(100, maxMarkets);
    const gamma: GammaMarketRaw[] = [];
    for (let offset = 0; offset < maxMarkets; offset += pageSize) {
      const page = await fetchGammaMarketsPage(pageSize, offset);
      gamma.push(...page);
      if (page.length < pageSize) break;
      if (gamma.length >= maxMarkets) break;
    }

    const minLiq = config.polymarket.minLiquidity;
    const maxCloseDeltaMs = config.polymarket.maxCloseDeltaHours * 3600_000;

    const eligible = gamma.filter((m) => {
      // Gamma sets `restricted: true` on most markets (jurisdiction / product flags).
      // We only read public prices, so do not drop them — that would empty the pool (eligibleRows: 0).
      if (m.acceptingOrders === false) return false;
      const liq =
        typeof m.liquidityNum === "number"
          ? m.liquidityNum
          : parseFloat(String(m.liquidity ?? "0"));
      if (minLiq > 0 && (!Number.isFinite(liq) || liq < minLiq)) return false;
      return true;
    });

    const bookCache = new Map<string, number | null>();

    for (const { market, orderbook } of candidates) {
      const ticker = market.ticker;
      const prefix = assetPrefixFromTicker(ticker);
      const prefixKw = KALSHI_PREFIX_TO_POLY_KEYWORDS[prefix];
      if (!prefixKw?.length) continue;

      const titleBits = [
        market.yes_sub_title,
        market.no_sub_title,
        market.ticker,
      ]
        .filter(Boolean)
        .join(" ");
      const tokens = new Set([
        ...prefixKw.map((k) => k.toLowerCase()),
        ...tokenize(titleBits),
      ]);

      const kalshiCloseMs = new Date(market.close_time).getTime();
      if (!Number.isFinite(kalshiCloseMs)) continue;

      const hayBase = eligible.map((m) => ({
        m,
        text: `${m.question ?? ""} ${m.slug ?? ""} ${m.groupItemTitle ?? ""}`.toLowerCase(),
      }));

      let best: { m: GammaMarketRaw; score: number; delta: number } | null = null;

      for (const { m, text } of hayBase) {
        const hits = keywordHits(text, tokens);
        if (hits < 1) continue;
        const endMs = m.endDate ? new Date(m.endDate).getTime() : NaN;
        if (!Number.isFinite(endMs)) continue;
        const delta = Math.abs(endMs - kalshiCloseMs);
        if (maxCloseDeltaMs > 0 && delta > maxCloseDeltaMs) continue;
        const score = hits * 100 - delta / 3600_000;
        if (!best || score > best.score) best = { m, score, delta };
      }

      if (!best) continue;

      const pm = best.m;
      const tokenIds = parseJsonArrayString(pm.clobTokenIds);
      const yesToken = tokenIds[0];
      let impliedYes: number | null = null;
      let sourceBook = false;

      if (yesToken && config.polymarket.preferClobMid) {
        if (!bookCache.has(yesToken)) {
          await this.throttleBook();
          const mid = await clobMidFromBook(yesToken);
          bookCache.set(yesToken, mid);
        }
        const mid = bookCache.get(yesToken);
        if (mid !== undefined && mid !== null) {
          impliedYes = mid;
          sourceBook = true;
        }
      }

      if (impliedYes === null) {
        impliedYes = parseOutcomeYesPrice(pm);
        sourceBook = false;
      }

      if (impliedYes === null) continue;

      const bestYesBid = orderbook.bestYesBid;
      const bestNoBid = orderbook.bestNoBid;
      if (!bestYesBid || !bestNoBid) continue;
      const impliedYesAsk = 1.0 - bestNoBid.price;
      const impliedNoAsk = 1.0 - bestYesBid.price;
      const yesBidKalshi = 1.0 - impliedNoAsk;
      const kalshiYesMid = (impliedYesAsk + yesBidKalshi) / 2;

      out.set(ticker, {
        impliedYesMid: impliedYes,
        kalshiYesMid,
        spreadKalshiMinusPoly: kalshiYesMid - impliedYes,
        matchedQuestion: String(pm.question ?? "").slice(0, 200),
        matchedSlug: pm.slug,
        conditionId: pm.conditionId,
        closeDeltaMs: best.delta,
        sourceBook,
        fetchedAt: Date.now(),
      });
    }

    log.info("Polymarket fetch complete", {
      candidates: candidates.length,
      gammaRows: gamma.length,
      eligibleRows: eligible.length,
      matches: out.size,
      durationMs: Date.now() - t0,
    });

    return out;
  }
}

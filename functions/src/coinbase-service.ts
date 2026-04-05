import { CBAdvancedTradeClient } from "coinbase-api";
import { config } from "./config";
import { createLogger } from "./logger";
import type { SpotSnapshot } from "./types";

const log = createLogger("coinbase");

export interface CandleRow {
  start: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Maps Kalshi crypto event prefixes to Coinbase Advanced Trade product IDs.
 * Only prefixes with a corresponding Coinbase spot market are included.
 */
export const KALSHI_PREFIX_TO_COINBASE: Record<string, string> = {
  KXBTC: "BTC-USD",
  KXETH: "ETH-USD",
  KXSOL: "SOL-USD",
  KXXRP: "XRP-USD",
  KXDOGE: "DOGE-USD",
  KXLTC: "LTC-USD",
  KXADA: "ADA-USD",
  KXLINK: "LINK-USD",
  KXAVAX: "AVAX-USD",
  KXDOT: "DOT-USD",
  KXSHIB: "SHIB-USD",
  KXBNB: "BNB-USD",
  KXTON: "TON-USD",
  KXTRX: "TRX-USD",
  KXBCH: "BCH-USD",
};

function coinbaseProductId(kalshiPrefix: string): string | undefined {
  return KALSHI_PREFIX_TO_COINBASE[kalshiPrefix];
}

function computeATR(candles: CandleRow[]): number {
  if (candles.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1]!;
    const curr = candles[i]!;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close),
    );
    sum += tr;
  }
  return sum / (candles.length - 1);
}

function spotMomentumPct(candles: CandleRow[]): number {
  if (candles.length < 2) return 0;
  const first = candles[0]!.open;
  const last = candles[candles.length - 1]!.close;
  if (first === 0) return 0;
  return ((last - first) / first) * 100;
}

export class CoinbaseService {
  private client: CBAdvancedTradeClient;

  constructor() {
    this.client = new CBAdvancedTradeClient({
      apiKey: config.coinbase.apiKey || undefined,
      apiSecret: config.coinbase.apiSecret || undefined,
    });
  }

  /**
   * Fetch current best bid/ask for one or more Coinbase product IDs.
   * Returns a map from product ID (e.g. "BTC-USD") to midpoint price.
   */
  async getSpotPrices(productIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (productIds.length === 0) return out;
    try {
      const resp = await this.client.getBestBidAsk({ product_ids: productIds });
      const pricebooks = (
        resp as {
          pricebooks?: Array<{
            product_id: string;
            bids?: Array<{ price: string }>;
            asks?: Array<{ price: string }>;
          }>;
        }
      ).pricebooks;
      if (!pricebooks) return out;
      for (const pb of pricebooks) {
        const bid = pb.bids?.[0]?.price;
        const ask = pb.asks?.[0]?.price;
        if (bid && ask) {
          const mid = (parseFloat(bid) + parseFloat(ask)) / 2;
          if (Number.isFinite(mid) && mid > 0) {
            out.set(pb.product_id, mid);
          }
        }
      }
    } catch (err) {
      log.warn("Failed to fetch Coinbase spot prices", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return out;
  }

  /**
   * Fetch recent 1-minute candles for a product.
   */
  async getRecentCandles(
    productId: string,
    count: number = 15,
  ): Promise<CandleRow[]> {
    try {
      const now = Math.floor(Date.now() / 1000);
      const start = now - count * 60 - 60;
      const resp = await this.client.getProductCandles({
        product_id: productId,
        granularity: "ONE_MINUTE",
        start: start.toString(),
        end: now.toString(),
      });
      const raw = (
        resp as {
          candles?: Array<{
            start: string;
            open: string;
            high: string;
            low: string;
            close: string;
            volume: string;
          }>;
        }
      ).candles;
      if (!raw || raw.length === 0) return [];
      return raw
        .map((c) => ({
          start: parseInt(c.start, 10),
          open: parseFloat(c.open),
          high: parseFloat(c.high),
          low: parseFloat(c.low),
          close: parseFloat(c.close),
          volume: parseFloat(c.volume),
        }))
        .sort((a, b) => a.start - b.start);
    } catch (err) {
      log.warn(`Failed to fetch candles for ${productId}`, {
        error: err instanceof Error ? err.message : String(err),
      });
      return [];
    }
  }

  /**
   * Build SpotSnapshot map for a set of Kalshi asset prefixes.
   * Fetches spot prices in one batch call, then candles per prefix.
   */
  async buildSpotDataMap(
    prefixes: string[],
  ): Promise<Map<string, SpotSnapshot>> {
    const out = new Map<string, SpotSnapshot>();
    const prefixToProduct = new Map<string, string>();
    for (const p of prefixes) {
      const pid = coinbaseProductId(p);
      if (pid) prefixToProduct.set(p, pid);
    }
    if (prefixToProduct.size === 0) return out;

    const productIds = [...new Set(prefixToProduct.values())];
    const spotPrices = await this.getSpotPrices(productIds);

    for (const [prefix, productId] of prefixToProduct) {
      const spot = spotPrices.get(productId);
      if (spot === undefined) continue;

      const candles = await this.getRecentCandles(productId, 15);
      const atr = computeATR(candles);
      const momentum = spotMomentumPct(candles);

      out.set(prefix, {
        spotPrice: spot,
        atr,
        spotMomentumPct: momentum,
        fetchedAt: Date.now(),
      });
    }

    if (out.size > 0) {
      log.info(`Spot data fetched for ${out.size} prefixes`, {
        prefixes: [...out.keys()],
      });
    }

    return out;
  }
}

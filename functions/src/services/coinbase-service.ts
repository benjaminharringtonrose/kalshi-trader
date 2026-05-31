import { CBAdvancedTradeClient } from "coinbase-api";
import { config } from "../config";
import { createLogger } from "../utils/logger";
import { formatUnknownError, isRetryableHttpError } from "../utils/unknown-error";
import type { SpotSnapshot } from "../types";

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
  KXHYPE: "HYPE-USD",
  KXTON: "TON-USD",
  KXTRX: "TRX-USD",
  KXBCH: "BCH-USD",
};

export function coinbaseProductId(kalshiPrefix: string): string | undefined {
  return KALSHI_PREFIX_TO_COINBASE[kalshiPrefix];
}

/** RSI + window momentum aligned with live `buildSpotDataMap` / strategy entry. */
export function spotEntryMetricsFromCandles(candles: CandleRow[]): {
  entryRsi: number;
  entrySpotMomentumPct: number;
  entryVolumeTrend: number;
  entryAtrPct: number;
  emaCrossUp: boolean;
} {
  const spot = candles.length > 0 ? candles[candles.length - 1]!.close : 0;
  const atr = computeATR(candles);
  const ema5 = computeEMA(candles, 5);
  const ema9 = computeEMA(candles, 9);
  return {
    entryRsi: computeRSI(candles),
    entrySpotMomentumPct: spotMomentumPct(candles),
    entryVolumeTrend: computeVolumeTrend(candles),
    entryAtrPct: spot > 0 ? (atr / spot) * 100 : 0,
    emaCrossUp: ema5 > ema9,
  };
}

/** 1 when EMA micro-trend aligns with trade side (YES=up, NO=down). */
export function entryEmaCrossAligned(
  sideIsYes: boolean,
  emaCrossUp: boolean,
): number {
  const aligned =
    (sideIsYes && emaCrossUp) || (!sideIsYes && !emaCrossUp);
  return aligned ? 1 : 0;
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

/** Signed % change from the start of the last `windowMinutes` 1m candles (open → latest close). */
export function candleWindowMovePct(
  candles: CandleRow[],
  windowMinutes: number,
): number {
  const need = Math.min(candles.length, Math.max(2, windowMinutes + 1));
  if (need < 2) return 0;
  return spotMomentumPct(candles.slice(-need));
}

function computeRSI(candles: CandleRow[], period: number = 14): number {
  if (candles.length < period + 1) return 50;
  const changes: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    changes.push(candles[i]!.close - candles[i - 1]!.close);
  }
  const recent = changes.slice(-period);
  let avgGain = 0;
  let avgLoss = 0;
  for (const c of recent) {
    if (c > 0) avgGain += c;
    else avgLoss += Math.abs(c);
  }
  avgGain /= period;
  avgLoss /= period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function computeEMA(candles: CandleRow[], period: number): number {
  if (candles.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = candles[0]!.close;
  for (let i = 1; i < candles.length; i++) {
    ema = (candles[i]!.close - ema) * k + ema;
  }
  return ema;
}

function computeVWAP(candles: CandleRow[]): number {
  let sumPV = 0;
  let sumV = 0;
  for (const c of candles) {
    const tp = (c.high + c.low + c.close) / 3;
    sumPV += tp * c.volume;
    sumV += c.volume;
  }
  return sumV > 0 ? sumPV / sumV : 0;
}

function computeVolumeTrend(candles: CandleRow[]): number {
  if (candles.length < 6) return 1.0;
  const recent = candles.slice(-3);
  const prior = candles.slice(-6, -3);
  const recentVol = recent.reduce((s, c) => s + c.volume, 0);
  const priorVol = prior.reduce((s, c) => s + c.volume, 0);
  return priorVol > 0 ? recentVol / priorVol : 1.0;
}

/** Like spotMomentumPct but each candle's return is weighted by its volume share. */
function computeVolumeWeightedMomentum(candles: CandleRow[]): number {
  if (candles.length < 2) return 0;
  let sumWeightedReturn = 0;
  let sumVolume = 0;
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1]!;
    const curr = candles[i]!;
    if (prev.close === 0) continue;
    const ret = (curr.close - prev.close) / prev.close;
    sumWeightedReturn += ret * curr.volume;
    sumVolume += curr.volume;
  }
  if (sumVolume === 0) return 0;
  return (sumWeightedReturn / sumVolume) * (candles.length - 1) * 100;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class CoinbaseService {
  private client: CBAdvancedTradeClient;
  /** Min ms between candle API calls (serialized). 0 = no pacing. */
  private candleMinIntervalMs = 0;
  private candlePaceChain: Promise<void> = Promise.resolve();

  constructor() {
    this.client = new CBAdvancedTradeClient({
      apiKey: config.coinbase.apiKey || undefined,
      apiSecret: config.coinbase.apiSecret || undefined,
    });
  }

  /** Throttle historical candle fetches (offline backfill). */
  setCandleRequestMinIntervalMs(ms: number): void {
    this.candleMinIntervalMs = Math.max(0, ms);
  }

  private async paceCandleRequest(): Promise<void> {
    if (this.candleMinIntervalMs <= 0) return;
    const interval = this.candleMinIntervalMs;
    const prev = this.candlePaceChain;
    let release!: () => void;
    this.candlePaceChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    await sleep(interval);
    release();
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
        error: formatUnknownError(err),
      });
    }
    return out;
  }

  /**
   * Fetch recent 1-minute candles for a product.
   */
  /**
   * 1m candles ending at `endUnixSec` (entry time). Used to backfill spot-at-entry on
   * historical trades without re-reading Firestore.
   */
  private async fetchCandlesEndingAtOnce(
    productId: string,
    endUnixSec: number,
    count: number,
  ): Promise<CandleRow[]> {
    await this.paceCandleRequest();
    const end = Math.floor(endUnixSec);
    const start = end - count * 60 - 120;
    const resp = await this.client.getProductCandles({
      product_id: productId,
      granularity: "ONE_MINUTE",
      start: String(start),
      end: String(end + 60),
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
    if (!raw?.length) return [];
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
  }

  async getCandlesEndingAt(
    productId: string,
    endUnixSec: number,
    count: number = 20,
  ): Promise<CandleRow[]> {
    const maxAttempts = 5;
    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.fetchCandlesEndingAtOnce(productId, endUnixSec, count);
      } catch (err) {
        lastErr = err;
        if (!isRetryableHttpError(err) || attempt >= maxAttempts) break;
        await sleep(1000 * Math.pow(2, attempt - 1));
      }
    }
    log.warn(`Failed to fetch candles at entry for ${productId}`, {
      endUnixSec,
      error: formatUnknownError(lastErr),
      retryable: isRetryableHttpError(lastErr),
    });
    return [];
  }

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
        error: formatUnknownError(err),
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

      const candles = await this.getRecentCandles(productId, 20);
      const atr = computeATR(candles);
      const momentum = spotMomentumPct(candles);
      const rsi = computeRSI(candles);
      const ema5 = computeEMA(candles, 5);
      const ema9 = computeEMA(candles, 9);
      const vwap = computeVWAP(candles);
      const volumeTrend = computeVolumeTrend(candles);
      const vwMomentum = computeVolumeWeightedMomentum(candles);

      out.set(prefix, {
        spotPrice: spot,
        atr,
        spotMomentumPct: momentum,
        rsi,
        ema5,
        ema9,
        emaCrossUp: ema5 > ema9,
        vwap,
        volumeTrend,
        volumeWeightedMomentumPct: vwMomentum,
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

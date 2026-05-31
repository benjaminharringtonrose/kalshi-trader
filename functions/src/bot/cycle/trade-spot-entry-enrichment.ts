/**
 * In-cycle backfill of `entryRsi`, `entrySpotMomentumPct`, and `entrySpotVsStrikePct`
 * so GRU inference matches training without extra Firestore reads after load.
 */
import type { TradeRecord } from "../../types";
import {
  CoinbaseService,
  coinbaseProductId,
  spotEntryMetricsFromCandles,
  type CandleRow,
} from "../../services/coinbase-service";
import { isExternalTrade } from "../../utils/trade-filters";
import { createLogger } from "../../utils/logger";
const log = createLogger("trade-spot-entry-enrichment");

function assetPrefixFromTicker(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  return first.replace(/\d+[Mm]$/, "") || first;
}

export function parseStrikeUsdFromTitle(title: string): number | null {
  const m = title.match(/\$([\d,]+\.?\d*)/);
  if (!m) return null;
  const val = parseFloat(m[1]!.replace(/,/g, ""));
  return Number.isFinite(val) && val > 0 ? val : null;
}

export function tradeNeedsSpotEntryBackfill(trade: TradeRecord): boolean {
  if (isExternalTrade(trade) || trade.synthetic === true) return false;
  const hasRsi =
    trade.entryRsi != null &&
    Number.isFinite(trade.entryRsi) &&
    trade.entryRsi !== 0;
  const hasMom =
    trade.entrySpotMomentumPct != null &&
    Number.isFinite(trade.entrySpotMomentumPct) &&
    trade.entrySpotMomentumPct !== 0;
  const hasStrike =
    trade.entrySpotVsStrikePct != null &&
    Number.isFinite(trade.entrySpotVsStrikePct) &&
    trade.entrySpotVsStrikePct !== 0;
  return !hasRsi || !hasMom || !hasStrike;
}

function entryUnixSec(trade: TradeRecord): number | null {
  const ms = new Date(trade.createdAt).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function spotVsStrikePct(spot: number, strike: number): number {
  return ((spot - strike) / strike) * 100;
}

type CandleCacheKey = string;

function cacheKey(productId: string, endUnixSec: number): CandleCacheKey {
  const minute = Math.floor(endUnixSec / 60);
  return `${productId}:${minute}`;
}

export type SpotEntryEnrichmentResult = {
  enrichedCount: number;
  skippedCount: number;
  fetchCount: number;
  patches: Array<{ id: string; patch: Partial<TradeRecord> }>;
};

/**
 * Mutates trades in place when backfill succeeds; returns Firestore patches to persist.
 */
export async function enrichTradesSpotAtEntry(args: {
  trades: TradeRecord[];
  coinbase: CoinbaseService;
  /** Cap Coinbase candle fetches per cycle (deduped by product+minute). */
  maxFetches?: number;
}): Promise<SpotEntryEnrichmentResult> {
  const maxFetches = Math.max(1, args.maxFetches ?? 48);
  const candleCache = new Map<CandleCacheKey, CandleRow[]>();
  const patches: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
  let enrichedCount = 0;
  let skippedCount = 0;
  let fetchCount = 0;

  for (const trade of args.trades) {
    if (!tradeNeedsSpotEntryBackfill(trade)) {
      skippedCount++;
      continue;
    }

    const endSec = entryUnixSec(trade);
    if (endSec === null) {
      skippedCount++;
      continue;
    }

    const prefix = assetPrefixFromTicker(trade.ticker);
    const productId = coinbaseProductId(prefix);
    if (!productId) {
      skippedCount++;
      continue;
    }

    const key = cacheKey(productId, endSec);
    let candles = candleCache.get(key);
    if (!candles) {
      if (fetchCount >= maxFetches) {
        skippedCount++;
        continue;
      }
      candles = await args.coinbase.getCandlesEndingAt(productId, endSec, 20);
      candleCache.set(key, candles);
      fetchCount++;
    }

    if (candles.length < 2) {
      skippedCount++;
      continue;
    }

    const patch: Partial<TradeRecord> = {};
    const { entryRsi, entrySpotMomentumPct } =
      spotEntryMetricsFromCandles(candles);

    if (
      trade.entryRsi == null ||
      !Number.isFinite(trade.entryRsi) ||
      trade.entryRsi === 0
    ) {
      patch.entryRsi = entryRsi;
      trade.entryRsi = entryRsi;
    }

    if (
      trade.entrySpotMomentumPct == null ||
      !Number.isFinite(trade.entrySpotMomentumPct) ||
      trade.entrySpotMomentumPct === 0
    ) {
      patch.entrySpotMomentumPct = entrySpotMomentumPct;
      trade.entrySpotMomentumPct = entrySpotMomentumPct;
    }

    if (
      trade.entrySpotVsStrikePct == null ||
      !Number.isFinite(trade.entrySpotVsStrikePct) ||
      trade.entrySpotVsStrikePct === 0
    ) {
      const strike = parseStrikeUsdFromTitle(trade.title);
      if (strike != null && strike > 0) {
        const spot = candles[candles.length - 1]!.close;
        if (Number.isFinite(spot) && spot > 0) {
          const pct = spotVsStrikePct(spot, strike);
          patch.entrySpotVsStrikePct = pct;
          trade.entrySpotVsStrikePct = pct;
        }
      }
    }

    if (Object.keys(patch).length === 0) {
      skippedCount++;
      continue;
    }

    patches.push({ id: trade.id, patch });
    enrichedCount++;
  }

  if (enrichedCount > 0) {
    log.info("Spot-at-entry cycle backfill", {
      enrichedCount,
      skippedCount,
      fetchCount,
      tradeCount: args.trades.length,
    });
  }

  return { enrichedCount, skippedCount, fetchCount, patches };
}

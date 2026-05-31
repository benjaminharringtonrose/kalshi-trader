/**
 * In-cycle and offline backfill of `entryRsi`, `entrySpotMomentumPct`, and
 * `entrySpotVsStrikePct` so GRU training/inference match live spot-at-entry.
 */
import type { TradeRecord } from "../../types";
import {
  CoinbaseService,
  coinbaseProductId,
  entryEmaCrossAligned,
  spotEntryMetricsFromCandles,
  type CandleRow,
} from "../../services/coinbase-service";
import { mapWithConcurrency } from "../../utils/concurrency";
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

function spotFieldMissing(v: number | undefined | null): boolean {
  return v == null || !Number.isFinite(v);
}

/** Legacy rows used `0` as unset; computed RSI is in (0, 100] or defaults to 50. */
function spotRsiMissing(v: number | undefined | null): boolean {
  return spotFieldMissing(v) || v === 0;
}

function titleHasParseableStrike(title: string): boolean {
  return parseStrikeUsdFromTitle(title) != null;
}

export function tradeNeedsSpotEntryBackfill(trade: TradeRecord): boolean {
  if (isExternalTrade(trade) || trade.synthetic === true) return false;
  if (spotRsiMissing(trade.entryRsi)) return true;
  if (spotFieldMissing(trade.entrySpotMomentumPct)) return true;
  if (
    titleHasParseableStrike(trade.title) &&
    spotFieldMissing(trade.entrySpotVsStrikePct)
  ) {
    return true;
  }
  if (spotFieldMissing(trade.entryVolumeTrend)) return true;
  if (spotFieldMissing(trade.entryAtrPct)) return true;
  if (spotFieldMissing(trade.entryEmaCrossAligned)) return true;
  return false;
}

function tradeSideIsYes(trade: TradeRecord): boolean {
  return (trade.yesContracts ?? 0) >= (trade.noContracts ?? 0);
}

function entryUnixSec(trade: TradeRecord): number | null {
  const ms = new Date(trade.createdAt).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function spotVsStrikePct(spot: number, strike: number): number {
  return ((spot - strike) / strike) * 100;
}

export type CandleCacheKey = string;

export function candleCacheKey(
  productId: string,
  endUnixSec: number,
): CandleCacheKey {
  const minute = Math.floor(endUnixSec / 60);
  return `${productId}:${minute}`;
}

/** Build patch for missing fields only; mutates `trade` when fields are set. */
export function applySpotEntryPatchFromCandles(
  trade: TradeRecord,
  candles: CandleRow[],
): Partial<TradeRecord> | null {
  if (candles.length < 2) return null;

  const patch: Partial<TradeRecord> = {};
  const metrics = spotEntryMetricsFromCandles(candles);
  const { entryRsi, entrySpotMomentumPct, entryVolumeTrend, entryAtrPct, emaCrossUp } =
    metrics;
  const sideIsYes = tradeSideIsYes(trade);
  const emaAligned = entryEmaCrossAligned(sideIsYes, emaCrossUp);

  if (spotRsiMissing(trade.entryRsi)) {
    patch.entryRsi = entryRsi;
    trade.entryRsi = entryRsi;
  }

  if (spotFieldMissing(trade.entrySpotMomentumPct)) {
    patch.entrySpotMomentumPct = entrySpotMomentumPct;
    trade.entrySpotMomentumPct = entrySpotMomentumPct;
  }

  if (
    trade.entryVolumeTrend == null ||
    !Number.isFinite(trade.entryVolumeTrend)
  ) {
    patch.entryVolumeTrend = entryVolumeTrend;
    trade.entryVolumeTrend = entryVolumeTrend;
  }

  if (trade.entryAtrPct == null || !Number.isFinite(trade.entryAtrPct)) {
    patch.entryAtrPct = entryAtrPct;
    trade.entryAtrPct = entryAtrPct;
  }

  if (
    trade.entryEmaCrossAligned == null ||
    !Number.isFinite(trade.entryEmaCrossAligned)
  ) {
    patch.entryEmaCrossAligned = emaAligned;
    trade.entryEmaCrossAligned = emaAligned;
  }

  if (
    titleHasParseableStrike(trade.title) &&
    spotFieldMissing(trade.entrySpotVsStrikePct)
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

  return Object.keys(patch).length > 0 ? patch : null;
}

type TradeFetchPlan = {
  trade: TradeRecord;
  productId: string;
  endSec: number;
  key: CandleCacheKey;
};

function planTradeFetches(trades: TradeRecord[]): {
  plans: TradeFetchPlan[];
  skippedCount: number;
} {
  const plans: TradeFetchPlan[] = [];
  let skippedCount = 0;

  for (const trade of trades) {
    if (!tradeNeedsSpotEntryBackfill(trade)) {
      skippedCount++;
      continue;
    }
    const endSec = entryUnixSec(trade);
    if (endSec === null) {
      skippedCount++;
      continue;
    }
    const productId = coinbaseProductId(assetPrefixFromTicker(trade.ticker));
    if (!productId) {
      skippedCount++;
      continue;
    }
    plans.push({
      trade,
      productId,
      endSec,
      key: candleCacheKey(productId, endSec),
    });
  }

  return { plans, skippedCount };
}

function cacheHasUsableCandles(
  cache: Map<CandleCacheKey, CandleRow[]>,
  key: CandleCacheKey,
): boolean {
  const rows = cache.get(key);
  return rows !== undefined && rows.length >= 2;
}

async function fetchCandleCache(
  plans: TradeFetchPlan[],
  coinbase: CoinbaseService,
  args: {
    maxFetches?: number;
    fetchConcurrency: number;
    seedCache?: Map<CandleCacheKey, CandleRow[]>;
  },
): Promise<{ cache: Map<CandleCacheKey, CandleRow[]>; fetchCount: number }> {
  const uniqueKeys: Array<{
    key: CandleCacheKey;
    productId: string;
    endSec: number;
  }> = [];
  const seen = new Set<CandleCacheKey>();
  for (const p of plans) {
    if (seen.has(p.key)) continue;
    seen.add(p.key);
    uniqueKeys.push({ key: p.key, productId: p.productId, endSec: p.endSec });
  }

  const cache = args.seedCache ?? new Map<CandleCacheKey, CandleRow[]>();
  const missing = uniqueKeys.filter((u) => !cacheHasUsableCandles(cache, u.key));
  const toFetch =
    args.maxFetches === undefined
      ? missing
      : missing.slice(0, Math.max(0, args.maxFetches));

  await mapWithConcurrency(
    toFetch,
    Math.max(1, args.fetchConcurrency),
    async ({ key, productId, endSec }) => {
      const candles = await coinbase.getCandlesEndingAt(productId, endSec, 20);
      cache.set(key, candles);
    },
  );

  return { cache, fetchCount: toFetch.length };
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
  /** Cap unique Coinbase candle fetches; omit for unlimited (offline). */
  maxFetches?: number;
  /** Parallel Coinbase requests (default 1). */
  fetchConcurrency?: number;
  /** Reuse candle rows across offline chunks (mutated in place). */
  candleCache?: Map<CandleCacheKey, CandleRow[]>;
}): Promise<SpotEntryEnrichmentResult> {
  const fetchConcurrency = Math.max(1, args.fetchConcurrency ?? 1);
  const { plans, skippedCount: planSkipped } = planTradeFetches(args.trades);

  const patches: Array<{ id: string; patch: Partial<TradeRecord> }> = [];
  let enrichedCount = 0;
  let skippedCount = planSkipped;

  if (plans.length === 0) {
    return { enrichedCount, skippedCount, fetchCount: 0, patches };
  }

  const { cache, fetchCount } = await fetchCandleCache(plans, args.coinbase, {
    maxFetches: args.maxFetches,
    fetchConcurrency,
    seedCache: args.candleCache,
  });

  const maxFetches = args.maxFetches;
  let uniqueKeysSeen = 0;
  const seenKeys = new Set<CandleCacheKey>();

  for (const plan of plans) {
    if (!seenKeys.has(plan.key)) {
      seenKeys.add(plan.key);
      uniqueKeysSeen++;
      if (maxFetches !== undefined && uniqueKeysSeen > maxFetches) {
        skippedCount++;
        continue;
      }
    }

    const candles = cache.get(plan.key);
    if (!candles || candles.length < 2) {
      skippedCount++;
      continue;
    }

    const patch = applySpotEntryPatchFromCandles(plan.trade, candles);
    if (!patch) {
      skippedCount++;
      continue;
    }

    patches.push({ id: plan.trade.id, patch });
    enrichedCount++;
  }

  if (enrichedCount > 0) {
    log.info("Spot-at-entry backfill", {
      enrichedCount,
      skippedCount,
      fetchCount,
      tradeCount: args.trades.length,
      fetchConcurrency,
    });
  }

  return { enrichedCount, skippedCount, fetchCount, patches };
}

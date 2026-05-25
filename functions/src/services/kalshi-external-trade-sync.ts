import { v4 as uuidv4 } from "uuid";
import type { Fill, Market } from "kalshi-typescript";
import { getPortfolioApi } from "./kalshi-client";
import { getMarketLiveOrHistorical } from "./kalshi-market-lookup";
import type { TradeRecord } from "../types";
import {
  loadKnownKalshiOrderIdsForSync,
  loadTrades,
  loadTradesForTicker,
  saveTradeIfOrderIdUnused,
  updateTrade,
  updateTradesBatch,
} from "../persistence/firestore-persistence";
import { throttleKalshiRest, withRateLimitRetries } from "./kalshi-rate-limit";
import { createLogger } from "../utils/logger";
import { config } from "../config";
import { fillOutcomeSide, fillIsBuy, fillIsSell } from "../utils/fill-compat";
import type { SettlementReconcileResult } from "./settlement-pnl-reconcile";
import {
  finalizeSettlementReconcileState,
  reconcileSettlementPnlAgainstMarkets,
} from "./settlement-pnl-reconcile";

const log = createLogger("kalshi-external-sync");

const PAGE_LIMIT = 100;
const STRATEGY = "kalshi-app";

/** Serial market fetches during manual sync — global throttle lives in market-lookup. */
const KALSHI_SYNC_MARKET_RECONCILE_CONCURRENCY = 1;

type KalshiMarketFetcher = (ticker: string) => Promise<Market>;

async function mapWithConcurrency<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let nextIndex = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const i = nextIndex++;
      if (i >= items.length) return;
      await fn(items[i]!);
    }
  }
  const n = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: n }, () => worker()));
}

/** Lookback for one-shot `sync_kalshi_app_trades` (HTTPS / app button). Engine sync uses env default. */
export const KALSHI_APP_MANUAL_SYNC_LOOKBACK_HOURS = 24;

function toNum(value: string | number | undefined | null): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function optionalSubaccount(): number | undefined {
  const raw = process.env.KALSHI_SUBACCOUNT?.trim();
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** Earliest fill timestamp to request from Kalshi (Unix seconds). */
function minTsFromLookbackHours(lookbackHours: number): number {
  const sec = Math.floor(Date.now() / 1000);
  return Math.max(0, sec - Math.max(1, lookbackHours) * 3600);
}

export async function fetchFillsSince(
  minTsSec: number,
  subaccount?: number,
): Promise<Fill[]> {
  const api = getPortfolioApi();
  const fills: Fill[] = [];
  let cursor: string | undefined;
  for (;;) {
    const response = await withRateLimitRetries(
      "getFills",
      () =>
        api.getFills(
          undefined,
          undefined,
          minTsSec,
          undefined,
          PAGE_LIMIT,
          cursor,
          subaccount,
        ),
      { throttle: throttleKalshiRest },
    );
    fills.push(...(response.data.fills ?? []));
    const next = response.data.cursor?.trim();
    if (!next) break;
    cursor = next;
  }
  return fills;
}

function normOrderId(id: string | undefined): string {
  return (id ?? "").trim();
}

/** Trades that may still reflect live Kalshi state (sync can update from fills / market). */
function isKalshiReconcilableStatus(status: TradeRecord["status"]): boolean {
  return status === "open" || status === "partial" || status === "pending";
}

export function collectKnownOrderIds(trades: TradeRecord[]): Set<string> {
  const s = new Set<string>();
  for (const t of trades) {
    const y = normOrderId(t.yesOrderId);
    const n = normOrderId(t.noOrderId);
    if (y) s.add(y);
    if (n) s.add(n);
  }
  return s;
}

/**
 * Avoid importing a fill we already represent: legacy rows without order ids, or any
 * settled row with the same ticker / side / size / cost (Kalshi-only duplicate).
 */
export function isFingerprintDuplicate(
  trades: TradeRecord[],
  ticker: string,
  side: "yes" | "no",
  contracts: number,
  totalCost: number,
): boolean {
  for (const t of trades) {
    if (t.ticker !== ticker) continue;
    const tContracts = side === "yes" ? t.yesContracts : t.noContracts;
    if (tContracts <= 0) continue;
    if (Math.abs(tContracts - contracts) > 0.0001) continue;
    if (Math.abs(t.totalCost - totalCost) > 0.05) continue;
    const oid =
      side === "yes" ? normOrderId(t.yesOrderId) : normOrderId(t.noOrderId);
    if (!oid) return true;
    if (t.status === "settled") return true;
  }
  return false;
}

function marketHasBinaryResult(market: {
  status?: string;
  result?: string | null;
}): market is typeof market & { result: "yes" | "no" } {
  const settled =
    market.status === "finalized" ||
    market.status === "determined" ||
    (market.result !== undefined &&
      market.result !== null &&
      market.result !== "");
  const r = market.result;
  return settled && (r === "yes" || r === "no");
}

function settlementPnlForTrade(
  trade: Pick<
    TradeRecord,
    "yesContracts" | "noContracts" | "totalCost"
  >,
  result: "yes" | "no",
): number {
  const payout = result === "yes" ? trade.yesContracts : trade.noContracts;
  return Math.round((payout - trade.totalCost) * 100) / 100;
}

/** Mirrors `trading-engine` placeholder detection so sync can refresh titles once Kalshi fills in strike text. */
export function hasPlaceholderMarketTitle(
  ticker: string,
  title: string | null | undefined,
): boolean {
  const text = (title ?? "").trim();
  if (!text) return true;
  if (text === ticker) return true;
  if (/target\s*price\s*:\s*tbd/i.test(text)) return true;
  if (/\babove\s+tbd\b/i.test(text)) return true;
  return false;
}

function titleFromMarket(market: Market, ticker: string): string {
  const ys = (market.yes_sub_title ?? "").trim();
  const ns = (market.no_sub_title ?? "").trim();
  if (ys && ns) return `${market.yes_sub_title} / ${market.no_sub_title}`;
  const generic = (market.title ?? "").trim();
  return generic || ticker;
}

function findTradeByKalshiOrderId(
  trades: TradeRecord[],
  orderId: string,
): TradeRecord | undefined {
  const oid = normOrderId(orderId);
  if (!oid) return undefined;
  return trades.find(
    (t) => normOrderId(t.yesOrderId) === oid || normOrderId(t.noOrderId) === oid,
  );
}

/**
 * When fills still include a known buy order, merge Kalshi-aggregated costs/prices
 * and current market metadata into the existing Firestore trade (no duplicate doc).
 */
async function reconcileKnownBuyOrderWithFills(
  existing: TradeRecord,
  agg: NonNullable<ReturnType<typeof aggregateBuyFillsForOrder>>,
  getMarket: KalshiMarketFetcher,
): Promise<Partial<TradeRecord> | null> {
  const market = await getMarket(agg.ticker);
  const nextTitle = titleFromMarket(market, agg.ticker);
  const price = agg.gross / agg.contracts;
  const totalCost = Math.round((agg.gross + agg.fees) * 100) / 100;
  const totalFees = Math.round(agg.fees * 100) / 100;

  const patch: Partial<TradeRecord> = {};

  if (
    !hasPlaceholderMarketTitle(agg.ticker, nextTitle) &&
    (hasPlaceholderMarketTitle(existing.ticker, existing.title) ||
      existing.title !== nextTitle)
  ) {
    patch.title = nextTitle;
  }

  const closeAt = market.close_time ?? null;
  if (closeAt && existing.marketCloseAt !== closeAt) {
    patch.marketCloseAt = closeAt;
  }

  const costDrift = Math.abs(existing.totalCost - totalCost) > 0.02;
  const feeDrift = Math.abs(existing.totalFees - totalFees) > 0.02;
  const priceDriftYes =
    agg.side === "yes" && Math.abs(existing.yesPrice - price) > 0.0005;
  const priceDriftNo =
    agg.side === "no" && Math.abs(existing.noPrice - price) > 0.0005;
  if (costDrift || feeDrift || priceDriftYes || priceDriftNo) {
    patch.totalCost = totalCost;
    patch.totalFees = totalFees;
    if (agg.side === "yes") patch.yesPrice = price;
    if (agg.side === "no") patch.noPrice = price;
  }

  const effectiveCost = patch.totalCost ?? existing.totalCost;
  if (marketHasBinaryResult(market) && isKalshiReconcilableStatus(existing.status)) {
    const result = market.result;
    const pnl = settlementPnlForTrade(
      {
        yesContracts: existing.yesContracts,
        noContracts: existing.noContracts,
        totalCost: effectiveCost,
      },
      result,
    );
    patch.status = "settled";
    patch.pnl = pnl;
    patch.settledAt =
      (typeof market.close_time === "string" && market.close_time.length > 0
        ? market.close_time
        : null) ?? new Date().toISOString();
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * Refresh title / close time / settlement from Kalshi market alone (no fills required).
 * Used on manual dashboard sync so TBD titles resolve when Kalshi updates the contract.
 */
function reconcileTradeFieldsFromMarket(
  trade: TradeRecord,
  market: Market,
): Partial<TradeRecord> | null {
  const nextTitle = titleFromMarket(market, trade.ticker);
  const patch: Partial<TradeRecord> = {};

  if (
    !hasPlaceholderMarketTitle(trade.ticker, nextTitle) &&
    (hasPlaceholderMarketTitle(trade.ticker, trade.title) ||
      trade.title !== nextTitle)
  ) {
    patch.title = nextTitle;
  }

  const closeAt = market.close_time ?? null;
  if (closeAt && trade.marketCloseAt !== closeAt) {
    patch.marketCloseAt = closeAt;
  }

  const effectiveCost = trade.totalCost;
  if (marketHasBinaryResult(market) && isKalshiReconcilableStatus(trade.status)) {
    const result = market.result;
    const pnl = settlementPnlForTrade(
      {
        yesContracts: trade.yesContracts,
        noContracts: trade.noContracts,
        totalCost: effectiveCost,
      },
      result,
    );
    patch.status = "settled";
    patch.pnl = pnl;
    patch.settledAt =
      (typeof market.close_time === "string" && market.close_time.length > 0
        ? market.close_time
        : null) ?? new Date().toISOString();
  }

  if (trade.status === "settled" && trade.pnl == null && marketHasBinaryResult(market)) {
    const result = market.result;
    patch.pnl = settlementPnlForTrade(
      {
        yesContracts: trade.yesContracts,
        noContracts: trade.noContracts,
        totalCost: effectiveCost,
      },
      result,
    );
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

async function reconcileTradesAgainstMarketsForManualSync(
  out: SyncKalshiAppTradesResult,
  getMarket: KalshiMarketFetcher,
  allTrades: TradeRecord[],
): Promise<void> {
  const candidates = allTrades.filter(
    (t) =>
      hasPlaceholderMarketTitle(t.ticker, t.title) ||
      isKalshiReconcilableStatus(t.status) ||
      (t.status === "settled" && t.pnl == null),
  );
  if (candidates.length === 0) return;

  const byTicker = new Map<string, TradeRecord[]>();
  for (const t of candidates) {
    const arr = byTicker.get(t.ticker) ?? [];
    arr.push(t);
    byTicker.set(t.ticker, arr);
  }

  const tickerEntries = Array.from(byTicker.entries());
  await mapWithConcurrency(
    tickerEntries,
    KALSHI_SYNC_MARKET_RECONCILE_CONCURRENCY,
    async ([ticker, list]) => {
      try {
        const market = await getMarket(ticker);
        const batchUpdates: Array<{
          id: string;
          patch: Partial<TradeRecord>;
        }> = [];
        for (const trade of list) {
          const patch = reconcileTradeFieldsFromMarket(trade, market);
          if (!patch || Object.keys(patch).length === 0) continue;
          const marketSyncNote = "refreshed via Kalshi market sync";
          const alreadyNoted =
            trade.entryReason?.includes(marketSyncNote) === true;
          const nextReason = alreadyNoted
            ? trade.entryReason
            : `${trade.entryReason ?? ""}${trade.entryReason ? " | " : ""}${marketSyncNote}`;
          batchUpdates.push({
            id: trade.id,
            patch: { ...patch, entryReason: nextReason },
          });
          out.reconciledFromMarkets++;
          log.info("Reconciled trade from Kalshi market", {
            tradeId: trade.id,
            ticker,
            keys: Object.keys(patch),
          });
        }
        if (batchUpdates.length > 0) {
          await updateTradesBatch(batchUpdates);
        }
      } catch (err) {
        out.errors++;
        log.warn("Market reconcile failed for ticker", {
          ticker,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );
}

/**
 * Aggregate buy fills for one order (manual app entries are buys opening risk).
 */
export function aggregateBuyFillsForOrder(fills: Fill[]): {
  ticker: string;
  side: "yes" | "no";
  contracts: number;
  gross: number;
  fees: number;
  createdAt: string;
} | null {
  const buys = fills.filter((f) => fillIsBuy(f));
  if (buys.length === 0) return null;
  const first = buys[0]!;
  const ticker = first.ticker || first.market_ticker;
  const side = fillOutcomeSide(first);
  let contracts = 0;
  let gross = 0;
  let fees = 0;
  let minTime = "";
  for (const f of buys) {
    if (fillOutcomeSide(f) !== side) continue;
    const c = toNum(f.count_fp);
    const price =
      fillOutcomeSide(f) === "yes" ? toNum(f.yes_price_dollars) : toNum(f.no_price_dollars);
    contracts += c;
    gross += c * price;
    fees += toNum(f.fee_cost);
    const ts = f.created_time ?? "";
    if (!minTime || (ts && ts < minTime)) minTime = ts;
  }
  if (contracts <= 0) return null;
  return {
    ticker,
    side,
    contracts,
    gross,
    fees,
    createdAt: minTime || new Date().toISOString(),
  };
}

async function buildTradeRecordFromOrder(
  orderId: string,
  agg: NonNullable<ReturnType<typeof aggregateBuyFillsForOrder>>,
  getMarket: KalshiMarketFetcher,
): Promise<TradeRecord> {
  const market = await getMarket(agg.ticker);
  const title = market.yes_sub_title
    ? `${market.yes_sub_title} / ${market.no_sub_title}`
    : (market.title ?? agg.ticker);

  const price = agg.gross / agg.contracts;
  const totalCost = Math.round((agg.gross + agg.fees) * 100) / 100;
  const totalFees = Math.round(agg.fees * 100) / 100;

  const yesOrderId = agg.side === "yes" ? orderId : "";
  const noOrderId = agg.side === "no" ? orderId : "";
  const yesContracts = agg.side === "yes" ? agg.contracts : 0;
  const noContracts = agg.side === "no" ? agg.contracts : 0;
  const yesPrice = agg.side === "yes" ? price : 0;
  const noPrice = agg.side === "no" ? price : 0;

  const base: Omit<TradeRecord, "status" | "pnl" | "settledAt"> = {
    id: uuidv4(),
    ticker: agg.ticker,
    title,
    strategy: STRATEGY,
    entryReason: "Imported from Kalshi account fills",
    yesOrderId,
    noOrderId,
    yesPrice,
    noPrice,
    yesContracts,
    noContracts,
    totalCost,
    totalFees,
    edgePct: 0,
    marketCloseAt: market.close_time ?? null,
    createdAt: agg.createdAt,
    paperTrade: false,
    external: true,
  };

  if (marketHasBinaryResult(market)) {
    const result = market.result;
    const pnl = settlementPnlForTrade(
      { yesContracts, noContracts, totalCost },
      result,
    );
    const settledAt = new Date().toISOString();
    return {
      ...base,
      status: "settled",
      pnl,
      settledAt,
    };
  }

  return {
    ...base,
    status: "open",
    pnl: null,
    settledAt: null,
  };
}

export interface SyncKalshiAppTradesResult {
  imported: number;
  settledFromSells: number;
  partialFromSells: number;
  skippedAlreadyTracked: number;
  skippedNoBuyFills: number;
  skippedLikelyDuplicate: number;
  /** Existing trade updated from Kalshi fills + market (known order id). */
  reconciledBuyFills: number;
  /** Manual sync: trades updated from Kalshi market API (titles, settlement, etc.). */
  reconciledFromMarkets: number;
  errors: number;
  /** Present when manual sync ran settlement P&L reconciliation against market results. */
  settlementReconcile?: SettlementReconcileResult;
}

export type SyncKalshiAppTradesOptions = {
  /** When true (e.g. HTTPS `sync_kalshi_app_trades`), run even if `SYNC_KALSHI_APP_TRADES` is false. */
  ignoreConfig?: boolean;
  /** Overrides `SYNC_KALSHI_APP_TRADES_LOOKBACK_HOURS` for this run (minimum 1 hour). */
  lookbackHours?: number;
  /**
   * When true with `ignoreConfig`, after market-title reconcile runs settlement P&L
   * reconcile (shared Kalshi market cache). Default false — engine/manual sync-alone unchanged.
   */
  alsoReconcileSettlementPnl?: boolean;
  /**
   * Skip per-ticker market title/settlement refresh (faster dashboard Kalshi refresh).
   * P&L reconcile still runs when `alsoReconcileSettlementPnl` is set.
   */
  skipMarketTitleReconcile?: boolean;
};

/**
 * Inserts Firestore `trades` for Kalshi **buy** fills whose `order_id` is not
 * already linked to a stored trade. Uses the Portfolio fills API (same account as API keys).
 */
export async function syncKalshiAppTradesFromApi(
  options?: SyncKalshiAppTradesOptions,
): Promise<SyncKalshiAppTradesResult> {
  const out: SyncKalshiAppTradesResult = {
    imported: 0,
    settledFromSells: 0,
    partialFromSells: 0,
    skippedAlreadyTracked: 0,
    skippedNoBuyFills: 0,
    skippedLikelyDuplicate: 0,
    reconciledBuyFills: 0,
    reconciledFromMarkets: 0,
    errors: 0,
  };

  if (config.paperTrade) {
    return out;
  }

  if (!options?.ignoreConfig && !config.syncKalshiAppTrades) {
    return out;
  }

  log.info("Kalshi app trade sync started", {
    lookbackHours: options?.lookbackHours ?? config.syncKalshiAppTradesLookbackHours,
    skipMarketTitleReconcile: options?.skipMarketTitleReconcile ?? false,
    alsoReconcileSettlementPnl: options?.alsoReconcileSettlementPnl ?? false,
  });

  const marketCache = new Map<string, Promise<Market>>();
  const getMarketCached: KalshiMarketFetcher = (ticker: string) => {
    let p = marketCache.get(ticker);
    if (!p) {
      p = getMarketLiveOrHistorical(ticker);
      marketCache.set(ticker, p);
    }
    return p;
  };

  const known = await loadKnownKalshiOrderIdsForSync();
  const tickerTradesCache = new Map<string, TradeRecord[]>();

  async function tradesForTicker(ticker: string): Promise<TradeRecord[]> {
    let rows = tickerTradesCache.get(ticker);
    if (!rows) {
      rows = await loadTradesForTicker(ticker);
      tickerTradesCache.set(ticker, rows);
    }
    return rows;
  }

  const lookbackHours = Math.max(
    1,
    options?.lookbackHours ?? config.syncKalshiAppTradesLookbackHours,
  );
  const minTs = minTsFromLookbackHours(lookbackHours);
  let fills: Fill[];
  try {
    log.info("Kalshi app trade sync: fetching fills");
    fills = await fetchFillsSince(minTs, optionalSubaccount());
    log.info("Kalshi app trade sync: fills loaded", { count: fills.length });
  } catch (err) {
    log.warn("Kalshi fills fetch failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    out.errors += 1;
    return out;
  }

  const byOrder = new Map<string, Fill[]>();
  for (const f of fills) {
    const oid = f.order_id;
    const arr = byOrder.get(oid) ?? [];
    arr.push(f);
    byOrder.set(oid, arr);
  }

  const sellFills = fills
    .filter((f) => fillIsSell(f))
    .sort((a, b) => {
      const at = a.created_time ?? "";
      const bt = b.created_time ?? "";
      return at.localeCompare(bt);
    });
  const touchedTickerSide = new Set<string>();
  for (const fill of sellFills) {
    const ticker = (fill.ticker || fill.market_ticker || "").trim();
    const side = fillOutcomeSide(fill);
    if (!ticker || (side !== "yes" && side !== "no")) continue;
    const soldContracts = toNum(fill.count_fp);
    if (soldContracts <= 0) continue;
    const sellPrice =
      side === "yes"
        ? toNum(fill.yes_price_dollars)
        : toNum(fill.no_price_dollars);
    const sellFee = toNum(fill.fee_cost);
    if (sellPrice <= 0) continue;
    const key = `${ticker}|${side}`;
    if (!touchedTickerSide.has(key)) {
      await tradesForTicker(ticker);
      touchedTickerSide.add(key);
    }
    const tickerTrades = await tradesForTicker(ticker);
    const open = tickerTrades
      .filter((t) => isKalshiReconcilableStatus(t.status))
      .filter((t) => (side === "yes" ? t.yesContracts : t.noContracts) > 0)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (open.length === 0) continue;

    let remainingSell = soldContracts;
    for (const trade of open) {
      if (remainingSell <= 0) break;
      const sideContracts = side === "yes" ? trade.yesContracts : trade.noContracts;
      if (sideContracts <= 0) continue;
      const alloc = Math.min(sideContracts, remainingSell);
      if (alloc <= 0) continue;
      remainingSell -= alloc;

      const beforeTotalContracts = trade.yesContracts + trade.noContracts;
      if (beforeTotalContracts <= 0) continue;
      const entryCostAlloc = (trade.totalCost * alloc) / beforeTotalContracts;
      const entryFeesAlloc = (trade.totalFees * alloc) / beforeTotalContracts;
      const exitProceeds = alloc * sellPrice - sellFee * (alloc / soldContracts);
      const realizedPnl =
        Math.round((exitProceeds - entryCostAlloc) * 100) / 100;
      const nextYes =
        side === "yes"
          ? Math.max(0, trade.yesContracts - alloc)
          : trade.yesContracts;
      const nextNo =
        side === "no"
          ? Math.max(0, trade.noContracts - alloc)
          : trade.noContracts;
      const fullyClosed = nextYes + nextNo <= 0.0001;
      const settledAt = fill.created_time ?? new Date().toISOString();
      if (fullyClosed) {
        const priorPnl = trade.pnl ?? 0;
        const nextPnl = Math.round((priorPnl + realizedPnl) * 100) / 100;
        await updateTrade(trade.id, {
          status: "settled",
          settledAt,
          pnl: nextPnl,
          entryReason: `${trade.entryReason ?? ""}${trade.entryReason ? " | " : ""}closed via Kalshi app sync`,
        });
        trade.status = "settled";
        trade.settledAt = settledAt;
        trade.pnl = nextPnl;
        out.settledFromSells++;
      } else {
        const priorPnl = trade.pnl ?? 0;
        const nextPnl = Math.round((priorPnl + realizedPnl) * 100) / 100;
        const nextTotalCost = Math.max(0, trade.totalCost - entryCostAlloc);
        const nextTotalFees = Math.max(0, trade.totalFees - entryFeesAlloc);
        await updateTrade(trade.id, {
          status: "partial",
          yesContracts: Math.round(nextYes * 10000) / 10000,
          noContracts: Math.round(nextNo * 10000) / 10000,
          totalCost: Math.round(nextTotalCost * 100) / 100,
          totalFees: Math.round(nextTotalFees * 100) / 100,
          pnl: nextPnl,
          entryReason: `${trade.entryReason ?? ""}${trade.entryReason ? " | " : ""}partially closed via Kalshi app sync`,
        });
        trade.status = "partial";
        trade.yesContracts = Math.round(nextYes * 10000) / 10000;
        trade.noContracts = Math.round(nextNo * 10000) / 10000;
        trade.totalCost = Math.round(nextTotalCost * 100) / 100;
        trade.totalFees = Math.round(nextTotalFees * 100) / 100;
        trade.pnl = nextPnl;
        out.partialFromSells++;
      }
    }
  }

  for (const [orderId, orderFills] of byOrder) {
    const oid = normOrderId(orderId);
    if (!oid) continue;
    const aggForOrder = aggregateBuyFillsForOrder(orderFills);
    if (known.has(oid)) {
      if (!aggForOrder) {
        out.skippedAlreadyTracked++;
        continue;
      }
      try {
        const tickerRows = await tradesForTicker(aggForOrder.ticker);
        const existing = findTradeByKalshiOrderId(tickerRows, oid);
        if (!existing) {
          out.skippedAlreadyTracked++;
          continue;
        }
        const patch = await reconcileKnownBuyOrderWithFills(
          existing,
          aggForOrder,
          getMarketCached,
        );
        if (patch && Object.keys(patch).length > 0) {
          await updateTrade(existing.id, patch);
          out.reconciledBuyFills++;
          log.info("Reconciled existing trade from Kalshi buy fills", {
            tradeId: existing.id,
            orderId: oid,
            ticker: aggForOrder.ticker,
            keys: Object.keys(patch),
          });
        } else {
          out.skippedAlreadyTracked++;
        }
      } catch (err) {
        out.errors++;
        log.warn("Buy-fill reconcile failed for known order", {
          orderId: oid,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }
    const agg = aggForOrder;
    if (!agg) {
      out.skippedNoBuyFills++;
      continue;
    }

    const provisionalCost = Math.round((agg.gross + agg.fees) * 100) / 100;
    if (
      isFingerprintDuplicate(
        await tradesForTicker(agg.ticker),
        agg.ticker,
        agg.side,
        agg.contracts,
        provisionalCost,
      )
    ) {
      out.skippedLikelyDuplicate++;
      continue;
    }

    try {
      const record = await buildTradeRecordFromOrder(oid, agg, getMarketCached);
      const saved = await saveTradeIfOrderIdUnused(record);
      if (saved === "skipped") {
        out.skippedAlreadyTracked++;
        continue;
      }
      if (normOrderId(record.yesOrderId)) known.add(normOrderId(record.yesOrderId));
      if (normOrderId(record.noOrderId)) known.add(normOrderId(record.noOrderId));
      out.imported++;
      log.info("Imported Kalshi app trade", {
        orderId: oid,
        ticker: record.ticker,
        side: agg.side,
        status: record.status,
      });
    } catch (err) {
      out.errors++;
      log.warn("Failed to import Kalshi order", {
        orderId: oid,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (options?.ignoreConfig) {
    let tradesForReconcile: TradeRecord[] | null = null;
    const loadTradesOnce = async (): Promise<TradeRecord[]> => {
      if (!tradesForReconcile) {
        log.info("Kalshi app trade sync: loading trades from Firestore");
        tradesForReconcile = await loadTrades();
        log.info("Kalshi app trade sync: trades loaded", {
          count: tradesForReconcile.length,
        });
      }
      return tradesForReconcile;
    };

    if (!options.skipMarketTitleReconcile) {
      await reconcileTradesAgainstMarketsForManualSync(
        out,
        getMarketCached,
        await loadTradesOnce(),
      );
    }

    if (options.alsoReconcileSettlementPnl) {
      log.info("Kalshi app trade sync: settlement reconcile starting", {
        fillCount: fills.length,
      });
      const settlementResult = await reconcileSettlementPnlAgainstMarkets(
        await loadTradesOnce(),
        getMarketCached,
        { fills },
      );
      out.settlementReconcile = settlementResult;
      await finalizeSettlementReconcileState();
      log.info("Kalshi app trade sync: settlement P&L reconcile done", {
        updated: settlementResult.updated,
        checked: settlementResult.checked,
      });
    }
  }

  log.info("Kalshi app trade sync finished", { ...out });
  return out;
}

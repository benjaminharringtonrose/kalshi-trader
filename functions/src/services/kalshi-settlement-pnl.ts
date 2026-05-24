import { getPortfolioApi } from "./kalshi-client";
import { config } from "../config";
import type { TradeRecord } from "../types";
import { createLogger } from "../utils/logger";

const log = createLogger("kalshi-settlement-pnl");

/** Pause between paginated `getSettlements` pages during bulk load. */
const SETTLEMENTS_PAGE_DELAY_MS = 250;
const SETTLEMENTS_PAGE_LIMIT = 100;
const SETTLEMENTS_MAX_RATE_LIMIT_RETRIES = 5;

export type RealSettlementPnl = {
  pnl: number;
  revenueDollars: number;
  costDollars: number;
};

export type FetchAllSettlementsOptions = {
  /** Unix seconds — narrows API pages to recent settlements. */
  minTs?: number;
  subaccount?: number;
  /** Ms to wait after each page (default {@link SETTLEMENTS_PAGE_DELAY_MS}). */
  pageDelayMs?: number;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function optionalSubaccount(): number | undefined {
  const raw = process.env.KALSHI_SUBACCOUNT?.trim();
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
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
  const headers = (
    err as { response?: { headers?: Record<string, unknown> } }
  ).response?.headers;
  if (!headers) return null;
  const raw =
    headers["retry-after"] ?? headers["Retry-After"] ?? headers["retry_after"];
  if (raw === undefined || raw === null) return null;
  const sec = parseInt(String(raw), 10);
  if (Number.isNaN(sec) || sec < 0) return null;
  return sec * 1000;
}

type SettlementRow = {
  ticker?: string;
  revenue?: number;
  yes_total_cost_dollars?: string | number;
  no_total_cost_dollars?: string | number;
};

function parseSettlementRow(row: SettlementRow): RealSettlementPnl | null {
  const ticker = (row.ticker ?? "").trim();
  if (!ticker) return null;

  const revRaw = row.revenue;
  if (typeof revRaw !== "number" || !Number.isFinite(revRaw)) {
    return null;
  }
  const revenueDollars = revRaw / 100;
  const y = parseFloat(String(row.yes_total_cost_dollars ?? ""));
  const n = parseFloat(String(row.no_total_cost_dollars ?? ""));
  if (!Number.isFinite(y) || !Number.isFinite(n)) {
    return null;
  }
  const costDollars = y + n;
  const pnl = Math.round((revenueDollars - costDollars) * 100) / 100;
  if (!Number.isFinite(pnl)) return null;
  return { pnl, revenueDollars, costDollars };
}

/** Earliest settlement timestamp (Unix sec) for reconcile, with one-day buffer. */
export function minSettlementTsFromTrades(
  trades: TradeRecord[],
): number | undefined {
  let minMs = Infinity;
  for (const t of trades) {
    if (t.status !== "settled" || !t.settledAt) continue;
    const ms = Date.parse(t.settledAt);
    if (Number.isFinite(ms)) minMs = Math.min(minMs, ms);
  }
  if (!Number.isFinite(minMs)) return undefined;
  return Math.max(0, Math.floor(minMs / 1000) - 86_400);
}

/**
 * Paginated `getSettlements` (no per-ticker filter). One sweep for manual refresh.
 */
export async function fetchAllSettlementPnlByTicker(
  options?: FetchAllSettlementsOptions,
): Promise<Map<string, RealSettlementPnl>> {
  const out = new Map<string, RealSettlementPnl>();
  if (config.paperTrade) return out;

  const api = getPortfolioApi();
  const subaccount = options?.subaccount ?? optionalSubaccount();
  const pageDelayMs = options?.pageDelayMs ?? SETTLEMENTS_PAGE_DELAY_MS;
  let cursor: string | undefined;

  for (;;) {
    let response;
    let attempt = 0;
    for (;;) {
      try {
        response = await api.getSettlements(
          SETTLEMENTS_PAGE_LIMIT,
          cursor,
          undefined,
          undefined,
          options?.minTs,
          undefined,
          subaccount,
        );
        break;
      } catch (err) {
        if (!isRateLimitedError(err) || attempt >= SETTLEMENTS_MAX_RATE_LIMIT_RETRIES) {
          log.warn("Bulk settlements fetch failed", {
            error: err instanceof Error ? err.message : String(err),
            cursor: cursor ?? "(first)",
          });
          return out;
        }
        attempt += 1;
        const waitMs = retryAfterMsFromError(err) ?? 2_000;
        log.warn("Settlements rate limited — backing off", {
          waitMs,
          attempt,
        });
        await sleep(waitMs);
      }
    }

    const settlements = response.data.settlements ?? [];
    for (const row of settlements) {
      const parsed = parseSettlementRow(row as SettlementRow);
      if (parsed && row.ticker) {
        out.set(row.ticker, parsed);
      }
    }

    const next = response.data.cursor?.trim();
    if (!next) break;
    cursor = next;
    if (pageDelayMs > 0) await sleep(pageDelayMs);
  }

  log.info("Loaded Kalshi settlements for reconcile", { tickers: out.size });
  return out;
}

/**
 * Single-ticker lookup (trading engine). Prefer {@link fetchAllSettlementPnlByTicker}
 * when reconciling many trades.
 */
export async function fetchRealSettlementPnl(
  ticker: string,
): Promise<RealSettlementPnl | null> {
  if (config.paperTrade) return null;

  try {
    const res = await getPortfolioApi().getSettlements(
      SETTLEMENTS_PAGE_LIMIT,
      undefined,
      ticker,
      undefined,
      undefined,
      undefined,
      optionalSubaccount(),
    );
    const settlements = res.data.settlements ?? [];
    const s = settlements.find((x) => x.ticker === ticker);
    if (!s) return null;
    return parseSettlementRow(s as SettlementRow);
  } catch (err) {
    log.warn("Failed to fetch real settlement from Kalshi", {
      ticker,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/** Settled via sell / partial close — do not overwrite with hold-to-expiry reconcile. */
export function isEarlyExitSettledTrade(trade: TradeRecord): boolean {
  const reason = (trade.entryReason ?? "").toLowerCase();
  return (
    reason.includes("closed via kalshi app sync") ||
    reason.includes("partially closed via kalshi app sync")
  );
}

/**
 * Split ticker-level Kalshi settlement P&L across trade rows by cost share
 * (same allocation as `checkSettlements` in the trading engine).
 */
export function allocateSettlementPnlAcrossTrades(
  trades: TradeRecord[],
  totalPnl: number,
): Map<string, number> {
  const out = new Map<string, number>();
  if (trades.length === 0) return out;
  if (trades.length === 1) {
    out.set(trades[0]!.id, Math.round(totalPnl * 100) / 100);
    return out;
  }
  const totalCost = trades.reduce((sum, t) => sum + t.totalCost, 0);
  for (const trade of trades) {
    const costShare =
      totalCost > 0 ? trade.totalCost / totalCost : 1 / trades.length;
    out.set(trade.id, Math.round(totalPnl * costShare * 100) / 100);
  }
  return out;
}

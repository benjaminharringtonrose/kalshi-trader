import { getPortfolioApi } from "./kalshi-client";
import { config } from "../config";
import type { TradeRecord } from "../types";
import { createLogger } from "../utils/logger";

const log = createLogger("kalshi-settlement-pnl");

export type RealSettlementPnl = {
  pnl: number;
  revenueDollars: number;
  costDollars: number;
};

/**
 * Query Kalshi's settlements API for realized revenue/cost on a settled market.
 * Returns null if unavailable (paper mode, no row yet, or incomplete payload).
 */
export async function fetchRealSettlementPnl(
  ticker: string,
): Promise<RealSettlementPnl | null> {
  if (config.paperTrade) return null;

  try {
    const res = await getPortfolioApi().getSettlements(
      undefined,
      undefined,
      ticker,
    );
    const settlements = res.data.settlements ?? [];
    const s = settlements.find((x) => x.ticker === ticker);
    if (!s) return null;

    const revRaw = s.revenue;
    if (typeof revRaw !== "number" || !Number.isFinite(revRaw)) {
      log.warn("Kalshi settlement missing revenue — ignoring", { ticker });
      return null;
    }
    const revenueDollars = revRaw / 100;
    const y = parseFloat(String(s.yes_total_cost_dollars ?? ""));
    const n = parseFloat(String(s.no_total_cost_dollars ?? ""));
    if (!Number.isFinite(y) || !Number.isFinite(n)) {
      log.warn("Kalshi settlement missing cost fields — ignoring", {
        ticker,
        yes_total_cost_dollars: s.yes_total_cost_dollars,
        no_total_cost_dollars: s.no_total_cost_dollars,
      });
      return null;
    }
    const costDollars = y + n;
    const pnl = Math.round((revenueDollars - costDollars) * 100) / 100;
    if (!Number.isFinite(pnl)) return null;
    return { pnl, revenueDollars, costDollars };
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

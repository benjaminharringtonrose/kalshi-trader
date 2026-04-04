import { v4 as uuidv4 } from "uuid";
import { config } from "./config";
import { getOrdersApi } from "./kalshi-client";
import { fetchOrderbookWithRetry } from "./scanner";
import {
  loadPositions,
  deletePosition,
  loadTrades,
  updateTrade,
  loadPeakRoi,
  savePeakRoi,
  deletePeakRoi,
} from "./firestore-persistence";
import type { RiskManager } from "./risk";
import type { OpenPosition, TradeRecord, Alert, ParsedOrderbook, PriceSnapshot } from "./types";
import { impliedYesTrendStrength } from "./strategies/momentum-trend";
import { createLogger } from "./logger";

const log = createLogger("exit-monitor");

const TAKER_FEE_RATE = 0.07;

export function takerFee(priceDollars: number): number {
  return Math.ceil(TAKER_FEE_RATE * priceDollars * (1 - priceDollars) * 100) / 100;
}

function isDirectionalPosition(pos: OpenPosition): boolean {
  return (pos.yesContracts > 0) !== (pos.noContracts > 0);
}

export function impliedHeldLegStrictlyDecliningLastN(
  history: PriceSnapshot[],
  holdingSide: "yes" | "no",
  snapshotCount: number,
): boolean {
  if (snapshotCount < 2 || history.length < snapshotCount) return false;
  const slice = history.slice(-snapshotCount);
  for (let i = 1; i < slice.length; i++) {
    const prev = holdingSide === "yes" ? slice[i - 1]!.impliedYesAsk : slice[i - 1]!.impliedNoAsk;
    const curr = holdingSide === "yes" ? slice[i]!.impliedYesAsk : slice[i]!.impliedNoAsk;
    if (prev <= curr) return false;
  }
  return true;
}

export function isWithinCloseDeadline(
  marketCloseAt: string | null | undefined,
  deadlineMinutes: number,
): boolean {
  if (deadlineMinutes <= 0 || !marketCloseAt) return false;
  const closeMs = new Date(marketCloseAt).getTime();
  if (Number.isNaN(closeMs)) return false;
  return closeMs - Date.now() <= deadlineMinutes * 60_000;
}

export interface ExitResult {
  exitedPositions: OpenPosition[];
  alerts: Alert[];
  updatedTrades: TradeRecord[];
}

type ExitReason = "take_profit" | "stop_loss" | "reversal" | "trailing_stop" | "time_exit";

export async function checkExits(
  riskManager: RiskManager,
  priceHistoryMap: Map<string, PriceSnapshot[]>,
): Promise<ExitResult> {
  const positions = await loadPositions();
  const trades = await loadTrades();
  const exitedPositions: OpenPosition[] = [];
  const alerts: Alert[] = [];

  const directional = positions.filter(isDirectionalPosition);
  if (directional.length === 0) return { exitedPositions, alerts, updatedTrades: trades };

  const minProfitPct = config.exit.minProfitPct;
  const stopLossPct = config.exit.stopLossPct;
  const tpDecliningN = config.exit.takeProfitDecliningSnapshots;
  const trailGiveback = config.exit.trailingGivebackProfitPctPoints;
  const trailMinPeak = config.exit.trailingMinPeakProfitPct;
  const closeDeadlineMin = config.exit.closeDeadlineMinutes;

  for (const pos of directional) {
    try {
      const ob: ParsedOrderbook = await fetchOrderbookWithRetry(pos.ticker);

      const holdingSide: "yes" | "no" = pos.yesContracts > 0 ? "yes" : "no";
      const contracts = holdingSide === "yes" ? pos.yesContracts : pos.noContracts;

      const bestBid = holdingSide === "yes" ? ob.bestYesBid : ob.bestNoBid;
      if (!bestBid || bestBid.price <= 0) continue;
      if (bestBid.count < contracts) continue;

      const sellPrice = bestBid.price;
      const sellFeePerContract = takerFee(sellPrice);
      const sellProceedsPerContract = sellPrice - sellFeePerContract;
      const costPerContract = pos.totalCost / contracts;
      const netProfitPerContract = sellProceedsPerContract - costPerContract;
      const netProfitPct = (netProfitPerContract / costPerContract) * 100;
      const totalNetProfit = netProfitPerContract * contracts;

      const prevPeak = await loadPeakRoi(pos.ticker);
      const peakRoi = Math.max(prevPeak ?? netProfitPct, netProfitPct);
      await savePeakRoi(pos.ticker, peakRoi);

      const openTrade = trades.find((t) => t.ticker === pos.ticker && t.status === "open");
      let exitReason: ExitReason | null = null;

      if (isWithinCloseDeadline(openTrade?.marketCloseAt, closeDeadlineMin)) {
        exitReason = "time_exit";
      }

      if (!exitReason && config.exit.reversalExitEnabled) {
        const history = priceHistoryMap.get(pos.ticker) ?? [];
        const trend = impliedYesTrendStrength(history, config.exit.reversalMinSnapshots, config.momentum.minPriceMove);
        if (trend) {
          if (holdingSide === "yes" && trend.downStrength >= config.exit.reversalTrendStrength) {
            exitReason = "reversal";
          } else if (holdingSide === "no" && trend.upStrength >= config.exit.reversalTrendStrength) {
            exitReason = "reversal";
          }
        }
      }

      if (!exitReason && stopLossPct > 0 && netProfitPct <= -stopLossPct) {
        exitReason = "stop_loss";
      }

      if (!exitReason && trailGiveback > 0 && peakRoi >= trailMinPeak && peakRoi - netProfitPct >= trailGiveback) {
        exitReason = "trailing_stop";
      }

      if (!exitReason && netProfitPct >= minProfitPct) {
        const hist = priceHistoryMap.get(pos.ticker) ?? [];
        if (tpDecliningN < 2 || impliedHeldLegStrictlyDecliningLastN(hist, holdingSide, tpDecliningN)) {
          exitReason = "take_profit";
        }
      }

      if (!exitReason) continue;

      log.info("Exit triggered", {
        reason: exitReason,
        ticker: pos.ticker,
        side: holdingSide,
        netProfitPct: netProfitPct.toFixed(2),
      });

      const exitPnl = await executeSell(pos, holdingSide, contracts, sellPrice, alerts);
      if (exitPnl === null) continue;

      await deletePeakRoi(pos.ticker);
      await deletePosition(pos.ticker);

      if (openTrade) {
        await updateTrade(openTrade.id, {
          status: "settled",
          pnl: exitPnl,
          settledAt: new Date().toISOString(),
        });
        openTrade.status = "settled";
        openTrade.pnl = exitPnl;
        openTrade.settledAt = new Date().toISOString();
      }

      await riskManager.recordSettlement(exitPnl, pos.totalCost);
      riskManager.removePosition(pos.ticker);
      exitedPositions.push(pos);

      const reasonTag = exitReason.replace("_", "-");
      alerts.push({
        id: uuidv4(),
        severity: exitPnl >= 0 ? "success" : "warning",
        message: `Exit (${reasonTag}): sold ${contracts} ${holdingSide.toUpperCase()} of ${pos.ticker} @ $${sellPrice.toFixed(2)} | P&L: $${exitPnl.toFixed(2)} (${netProfitPct.toFixed(1)}%)`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      log.warn("Failed to check exit for position", {
        ticker: pos.ticker,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { exitedPositions, alerts, updatedTrades: trades };
}

async function executeSell(
  pos: OpenPosition,
  side: "yes" | "no",
  contracts: number,
  sellPrice: number,
  alerts: Alert[],
): Promise<number | null> {
  const sellFee = takerFee(sellPrice) * contracts;
  const grossProceeds = sellPrice * contracts;
  const netProceeds = grossProceeds - sellFee;
  const pnl = netProceeds - pos.totalCost;

  if (config.paperTrade) {
    log.info("[PAPER] Sell executed", {
      ticker: pos.ticker,
      side,
      pnl: pnl.toFixed(2),
    });
    return pnl;
  }

  try {
    const priceCents = Math.round(sellPrice * 100);
    const clientId = uuidv4();

    const result = await getOrdersApi().createOrder({
      ticker: pos.ticker,
      side,
      action: "sell" as const,
      count: contracts,
      client_order_id: clientId,
      time_in_force: "fill_or_kill" as const,
      ...(side === "yes" ? { yes_price: priceCents } : { no_price: priceCents }),
    });

    if (result.data.order.status !== "executed") {
      alerts.push({
        id: uuidv4(),
        severity: "warning",
        message: `Exit sell not filled for ${pos.ticker}: ${result.data.order.status}`,
        timestamp: new Date().toISOString(),
      });
      return null;
    }

    const actualFees = parseFloat(result.data.order.taker_fees_dollars);
    return grossProceeds - actualFees - pos.totalCost;
  } catch (err) {
    alerts.push({
      id: uuidv4(),
      severity: "warning",
      message: `Exit sell failed for ${pos.ticker}: ${err instanceof Error ? err.message : String(err)}`,
      timestamp: new Date().toISOString(),
    });
    return null;
  }
}

import { v4 as uuidv4 } from "uuid";
import { config } from "./config";
import { getOrdersApi } from "./kalshi-client";
import { fetchOrderbookWithRetry } from "./scanner";
import {
  loadPositions,
  deletePosition,
  loadTrades,
  updateTrade,
  saveTrade,
  savePosition,
  loadPeakRoi,
  savePeakRoi,
  deletePeakRoi,
} from "./firestore-persistence";
import type { RiskOverridesByMarket } from "./firestore-persistence";
import type { RiskManager } from "./risk";
import type { OpenPosition, TradeRecord, Alert, ParsedOrderbook, PriceSnapshot, SpotSnapshot } from "./types";
import { impliedYesTrendStrength } from "./strategies/momentum-trend";
import { recordActivity, riskContext } from "./activity-log";
import { createLogger } from "./logger";
import { apiErrorLogFields, formatApiError } from "./kalshi-api-error";
import {
  kalshiSidePriceCentsError,
  parseKalshiOrderDollars,
  priceDollarsToKalshiCents,
} from "./kalshi-order-params";
import { formatTickerAssetAbbrev } from "./ticker-display";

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

function msSincePositionOpen(pos: OpenPosition): number {
  const t = Date.parse(pos.openedAt);
  if (Number.isNaN(t)) return Number.POSITIVE_INFINITY;
  return Date.now() - t;
}

export interface ExitResult {
  exitedPositions: OpenPosition[];
  alerts: Alert[];
  updatedTrades: TradeRecord[];
}

type ExitReason = "take_profit" | "stop_loss" | "reversal" | "trailing_stop" | "time_exit" | "hedge" | "early_take_profit" | "early_cut_loss";

function allocatePnlAcrossTrades(
  openTrades: TradeRecord[],
  totalPnl: number,
): Array<{ trade: TradeRecord; pnl: number }> {
  if (openTrades.length === 0) return [];
  if (openTrades.length === 1) {
    return [{ trade: openTrades[0]!, pnl: totalPnl }];
  }

  const totalCost = openTrades.reduce((s, t) => s + t.totalCost, 0);
  const out: Array<{ trade: TradeRecord; pnl: number }> = [];
  let allocated = 0;

  for (let i = 0; i < openTrades.length; i++) {
    const trade = openTrades[i]!;
    const isLast = i === openTrades.length - 1;
    if (isLast) {
      const remainder = Math.round((totalPnl - allocated) * 100) / 100;
      out.push({ trade, pnl: remainder });
      continue;
    }
    const share = totalCost > 0 ? trade.totalCost / totalCost : 1 / openTrades.length;
    const tradePnl = Math.round(totalPnl * share * 100) / 100;
    out.push({ trade, pnl: tradePnl });
    allocated = Math.round((allocated + tradePnl) * 100) / 100;
  }

  return out;
}

function assetPrefix(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  return first.replace(/\d+[Mm]$/, "") || first;
}

function riskCfgForTicker(
  ticker: string,
  riskOverridesByMarket?: RiskOverridesByMarket,
): {
  maxPositionSize: number;
  maxOpenPositions: number;
  dailyLossLimit: number;
  totalCapitalLimit: number;
} {
  const ov = riskOverridesByMarket?.[assetPrefix(ticker) as keyof RiskOverridesByMarket];
  return {
    maxPositionSize: ov?.maxPositionSize ?? config.risk.maxPositionSize,
    // Global-only: max open positions is bot-wide, not per-market.
    maxOpenPositions: config.risk.maxOpenPositions,
    dailyLossLimit: ov?.dailyLossLimit ?? config.risk.dailyLossLimit,
    // Global-only: total capital limit is bot-wide, not per-market.
    totalCapitalLimit: config.risk.totalCapitalLimit,
  };
}

function parseStrikePrice(title: string): number | null {
  const m = title.match(/\$([\d,]+\.?\d*)/);
  if (!m) return null;
  const val = parseFloat(m[1].replace(/,/g, ""));
  return Number.isFinite(val) && val > 0 ? val : null;
}

function spotConfirmsPosition(
  spot: SpotSnapshot,
  strike: number,
  side: "yes" | "no",
): boolean {
  if (side === "yes") return spot.spotPrice > strike;
  return spot.spotPrice < strike;
}

function spotNearStrike(
  spot: SpotSnapshot,
  strike: number,
  thresholdPct: number,
): boolean {
  if (thresholdPct <= 0) return false;
  const distance = Math.abs(spot.spotPrice - strike) / strike;
  return distance <= thresholdPct / 100;
}

export async function checkExits(
  riskManager: RiskManager,
  priceHistoryMap: Map<string, PriceSnapshot[]>,
  spotDataMap?: Map<string, SpotSnapshot>,
  riskOverridesByMarket?: RiskOverridesByMarket,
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

      const openTradesForTicker = trades.filter(
        (t) => t.ticker === pos.ticker && t.status === "open",
      );
      const openTrade = openTradesForTicker[0];
      let exitReason: ExitReason | null = null;

      const nearClose = isWithinCloseDeadline(openTrade?.marketCloseAt, closeDeadlineMin);
      if (nearClose && netProfitPct < 0) {
        let spotSavesPosition = false;
        if (spotDataMap) {
          const spot = spotDataMap.get(assetPrefix(pos.ticker));
          const strike = parseStrikePrice(pos.title);
          if (spot && strike !== null) {
            spotSavesPosition =
              spotConfirmsPosition(spot, strike, holdingSide) ||
              spotNearStrike(spot, strike, config.exit.stopLossSpotProximityPct);
          }
        }
        if (spotSavesPosition) {
          log.info("Time-exit suppressed — spot price confirms position near close", {
            ticker: pos.ticker,
            side: holdingSide,
            netProfitPct: netProfitPct.toFixed(2),
          });
        } else {
          exitReason = "time_exit";
        }
      }

      if (nearClose && !exitReason) {
        log.info("Winning position near close — riding to settlement", {
          ticker: pos.ticker,
          side: holdingSide,
          netProfitPct: netProfitPct.toFixed(2),
          peakRoi: peakRoi.toFixed(2),
        });
        continue;
      }

      if (!exitReason && config.exit.reversalExitEnabled) {
        const holdOk =
          config.exit.reversalMinHoldMs <= 0 ||
          msSincePositionOpen(pos) >= config.exit.reversalMinHoldMs;

        if (holdOk) {
          const history = priceHistoryMap.get(pos.ticker) ?? [];
          const trend = impliedYesTrendStrength(
            history,
            config.exit.reversalMinSnapshots,
            config.exit.reversalMinPriceMove,
          );
          if (trend) {
            const strength = config.exit.reversalTrendStrength;
            const minDisp = config.exit.reversalMinDisplacement;
            let adverseDisplacementOk = true;
            if (minDisp > 0) {
              if (holdingSide === "yes") {
                adverseDisplacementOk = trend.displacement <= -minDisp;
              } else {
                adverseDisplacementOk = trend.displacement >= minDisp;
              }
            }

            let reversed =
              adverseDisplacementOk &&
              ((holdingSide === "yes" && trend.downStrength >= strength) ||
                (holdingSide === "no" && trend.upStrength >= strength));

            if (reversed && spotDataMap) {
              const spot = spotDataMap.get(assetPrefix(pos.ticker));
              const strike = parseStrikePrice(pos.title);
              if (spot && strike !== null) {
                if (spotConfirmsPosition(spot, strike, holdingSide)) {
                  log.info("Reversal suppressed — spot price confirms position", {
                    ticker: pos.ticker,
                    side: holdingSide,
                    spotPrice: spot.spotPrice,
                    strike,
                  });
                  reversed = false;
                } else if (spotNearStrike(spot, strike, config.exit.stopLossSpotProximityPct)) {
                  log.info("Reversal suppressed — spot price near strike", {
                    ticker: pos.ticker,
                    side: holdingSide,
                    spotPrice: spot.spotPrice,
                    strike,
                  });
                  reversed = false;
                }
              }
            }

            if (reversed) {
              const withinHedgeWindow = isWithinCloseDeadline(
                openTrade?.marketCloseAt,
                config.exit.hedgeMaxMinutesToClose,
              );

              if (
                config.exit.hedgeEnabled &&
                withinHedgeWindow &&
                netProfitPct < 0 &&
                !isHedgedPosition(pos)
              ) {
                const hedgeResult = await executeHedge(
                  pos,
                  holdingSide,
                  ob,
                  riskManager,
                  alerts,
                  openTrade?.entryReason,
                  netProfitPct,
                  riskOverridesByMarket,
                );
                if (hedgeResult) {
                  log.info("Hedge placed — holding both sides to settlement", {
                    ticker: pos.ticker,
                    originalSide: holdingSide,
                    hedgeSide: holdingSide === "yes" ? "no" : "yes",
                    hedgeContracts: hedgeResult.contracts,
                    hedgeCost: hedgeResult.cost.toFixed(2),
                  });
                  continue;
                }
              }
              exitReason = "reversal";
            }
          }
        }
      }

      if (
        !exitReason &&
        config.exit.earlyTakeProfitEnabled &&
        sellPrice >= config.exit.earlyTakeProfitPrice &&
        !isWithinCloseDeadline(openTrade?.marketCloseAt, config.exit.earlyTakeProfitMinMinutesLeft)
      ) {
        let spotConfirmsWin = false;
        if (spotDataMap) {
          const spot = spotDataMap.get(assetPrefix(pos.ticker));
          const strike = parseStrikePrice(pos.title);
          if (spot && strike !== null) {
            const distancePct = (Math.abs(spot.spotPrice - strike) / strike) * 100;
            spotConfirmsWin =
              distancePct <= config.exit.earlyTakeProfitMaxSpotDistancePct &&
              spotConfirmsPosition(spot, strike, holdingSide);
          }
        }
        if (spotConfirmsWin) {
          exitReason = "early_take_profit";
        }
      }

      if (
        !exitReason &&
        config.exit.earlyCutLossEnabled &&
        sellPrice <= config.exit.earlyCutLossPrice &&
        !isWithinCloseDeadline(openTrade?.marketCloseAt, config.exit.earlyCutLossMinMinutesLeft)
      ) {
        let spotConfirmsLoss = false;
        if (spotDataMap) {
          const spot = spotDataMap.get(assetPrefix(pos.ticker));
          const strike = parseStrikePrice(pos.title);
          if (spot && strike !== null) {
            const isLosingSide = !spotConfirmsPosition(spot, strike, holdingSide);
            const nearStrike = spotNearStrike(spot, strike, config.exit.stopLossSpotProximityPct);
            spotConfirmsLoss = isLosingSide && !nearStrike;
          }
        }
        if (spotConfirmsLoss) {
          exitReason = "early_cut_loss";
        }
      }

      if (!exitReason && stopLossPct > 0 && netProfitPct <= -stopLossPct) {
        let suppressStopLoss = false;
        let suppressReason = "";
        if (spotDataMap) {
          const spot = spotDataMap.get(assetPrefix(pos.ticker));
          const strike = parseStrikePrice(pos.title);
          if (spot && strike !== null) {
            if (spotConfirmsPosition(spot, strike, holdingSide)) {
              suppressStopLoss = true;
              suppressReason = "spot confirms position";
            } else if (spotNearStrike(spot, strike, config.exit.stopLossSpotProximityPct)) {
              suppressStopLoss = true;
              suppressReason = `spot within ${config.exit.stopLossSpotProximityPct}% of strike`;
            }
          }
        }
        if (suppressStopLoss) {
          log.info(`Stop-loss suppressed — ${suppressReason}`, {
            ticker: pos.ticker,
            side: holdingSide,
            netProfitPct: netProfitPct.toFixed(2),
          });
        } else {
          exitReason = "stop_loss";
        }
      }

      if (
        !exitReason &&
        trailGiveback > 0 &&
        netProfitPct > 0 &&
        peakRoi >= trailMinPeak &&
        peakRoi - netProfitPct >= trailGiveback
      ) {
        exitReason = "trailing_stop";
      }

      if (!exitReason && minProfitPct > 0 && netProfitPct >= minProfitPct) {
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

      if (openTradesForTicker.length > 0) {
        const settledAt = new Date().toISOString();
        const allocations = allocatePnlAcrossTrades(openTradesForTicker, exitPnl);
        for (const { trade, pnl } of allocations) {
          await updateTrade(trade.id, {
            status: "settled",
            pnl,
            settledAt,
          });
          trade.status = "settled";
          trade.pnl = pnl;
          trade.settledAt = settledAt;
        }
      }

      await riskManager.recordSettlement(exitPnl, pos.totalCost);
      riskManager.removePosition(pos.ticker);
      exitedPositions.push(pos);

      const exitFees = sellFeePerContract * contracts;
      await recordActivity({
        kind: "exit",
        ticker: pos.ticker,
        title: pos.title,
        tradeId: openTrade?.id,
        strategy: openTrade?.strategy,
        reason: `exit:${exitReason}`,
        side: holdingSide,
        contracts,
        price: sellPrice,
        pnl: exitPnl,
        totalCost: pos.totalCost,
        totalFees: exitFees,
        edgePct: openTrade?.edgePct,
        marketCloseAt: openTrade?.marketCloseAt ?? null,
        context: {
          exitReason,
          netProfitPct,
          peakRoi,
          totalNetProfit,
          sellProceedsPerContract,
          costPerContract,
          entryReason: openTrade?.entryReason,
          ...riskContext(riskManager),
        },
      });

      const reasonTag = exitReason.replace("_", "-");
      alerts.push({
        id: uuidv4(),
        severity: exitPnl >= 0 ? "success" : "warning",
        message: `Exit (${reasonTag}): sold ${contracts} ${holdingSide.toUpperCase()} of ${formatTickerAssetAbbrev(pos.ticker)} @ $${sellPrice.toFixed(2)} | P&L: $${exitPnl.toFixed(2)} (${netProfitPct.toFixed(1)}%)`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      log.warn("Failed to check exit for position", {
        ticker: pos.ticker,
        detail: formatApiError(err),
        ...apiErrorLogFields(err),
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
    const priceCents = priceDollarsToKalshiCents(sellPrice);
    const priceField = side === "yes" ? "yes_price" : "no_price";
    const priceErr = kalshiSidePriceCentsError(priceCents, priceField);
    if (priceErr) {
      log.warn("Exit sell skipped — invalid Kalshi price cents", {
        ticker: pos.ticker,
        side,
        sellPrice,
        priceCents,
        reason: priceErr,
      });
      alerts.push({
        id: uuidv4(),
        severity: "warning",
        message: `Exit sell skipped for ${formatTickerAssetAbbrev(pos.ticker)}: ${priceErr}`,
        timestamp: new Date().toISOString(),
      });
      return null;
    }
    const clientId = uuidv4();

    const result = await getOrdersApi().createOrder({
      ticker: pos.ticker,
      side,
      action: "sell" as const,
      count: Math.floor(contracts),
      client_order_id: clientId,
      time_in_force: "fill_or_kill" as const,
      ...(side === "yes" ? { yes_price: priceCents } : { no_price: priceCents }),
    });

    if (result.data.order.status !== "executed") {
      alerts.push({
        id: uuidv4(),
        severity: "warning",
        message: `Exit sell not filled for ${formatTickerAssetAbbrev(pos.ticker)}: ${result.data.order.status}`,
        timestamp: new Date().toISOString(),
      });
      return null;
    }

    const actualFees = parseKalshiOrderDollars(result.data.order.taker_fees_dollars);
    return grossProceeds - actualFees - pos.totalCost;
  } catch (err) {
    const detail = formatApiError(err);
    log.warn("Exit sell failed", { ticker: pos.ticker, detail, ...apiErrorLogFields(err) });
    alerts.push({
      id: uuidv4(),
      severity: "warning",
      message: `Exit sell failed for ${formatTickerAssetAbbrev(pos.ticker)}: ${detail}`,
      timestamp: new Date().toISOString(),
    });
    return null;
  }
}

function isHedgedPosition(pos: OpenPosition): boolean {
  return pos.yesContracts > 0 && pos.noContracts > 0;
}

/**
 * Instead of selling a losing position, buy the opposite side at a larger size.
 * If the market settles in the hedge direction, the hedge payout covers the original loss.
 *
 * Math: we need hedge contracts such that on settlement:
 *   hedgeContracts * $1 >= originalTotalCost + hedgeTotalCost
 *   → hedgeContracts >= (originalTotalCost + hedgeContracts * hedgeBuyPrice + hedgeContracts * hedgeFee)
 *   → hedgeContracts >= originalTotalCost / (1 - hedgeBuyPrice - hedgeFee)
 *
 * We then multiply by hedgeSizeMultiplier (default 1.5) to aim for profit, not just break-even.
 */
async function executeHedge(
  pos: OpenPosition,
  holdingSide: "yes" | "no",
  ob: ParsedOrderbook,
  riskManager: RiskManager,
  alerts: Alert[],
  originalEntryReason: string | undefined,
  netProfitPctBefore: number,
  riskOverridesByMarket?: RiskOverridesByMarket,
): Promise<{ contracts: number; cost: number } | null> {
  const hedgeSide: "yes" | "no" = holdingSide === "yes" ? "no" : "yes";
  const hedgeBestBid = hedgeSide === "yes" ? ob.bestNoBid : ob.bestYesBid;
  if (!hedgeBestBid || hedgeBestBid.price <= 0) return null;

  const hedgeBuyPrice = 1.0 - hedgeBestBid.price;
  if (hedgeBuyPrice <= 0 || hedgeBuyPrice >= 1) return null;

  const hedgeFee = takerFee(hedgeBuyPrice);
  const costPerHedge = hedgeBuyPrice + hedgeFee;
  const netPayoutPerHedge = 1.0 - costPerHedge;
  if (netPayoutPerHedge <= 0) return null;

  const breakEvenContracts = Math.ceil(pos.totalCost / netPayoutPerHedge);
  const targetContracts = Math.ceil(breakEvenContracts * config.exit.hedgeSizeMultiplier);
  if (targetContracts <= 0) return null;

  const hedgeTotalCost = targetContracts * costPerHedge;
  const priorTotalCost = pos.totalCost;

  const riskCheck = riskManager.canTrade(hedgeTotalCost, {
    ticker: pos.ticker,
    riskCfg: riskCfgForTicker(pos.ticker, riskOverridesByMarket),
  });
  if (!riskCheck.allowed) {
    log.info(`Hedge skipped: ${riskCheck.reason}`, { ticker: pos.ticker });
    return null;
  }

  if (hedgeBestBid.count < targetContracts) {
    log.info("Hedge skipped: insufficient counterparty depth", {
      ticker: pos.ticker,
      needed: targetContracts,
      available: hedgeBestBid.count,
    });
    return null;
  }

  let orderId = "";
  const clientId = uuidv4();

  if (config.paperTrade) {
    orderId = `paper-hedge-${uuidv4()}`;
    log.info("[PAPER] Hedge buy executed", {
      ticker: pos.ticker,
      side: hedgeSide,
      contracts: targetContracts,
      costPerContract: costPerHedge.toFixed(3),
      totalCost: hedgeTotalCost.toFixed(2),
    });
  } else {
    try {
      const priceCents = priceDollarsToKalshiCents(hedgeBuyPrice);
      const priceField = hedgeSide === "yes" ? "yes_price" : "no_price";
      const priceErr = kalshiSidePriceCentsError(priceCents, priceField);
      if (priceErr) {
        log.warn("Hedge buy skipped — invalid Kalshi price cents", {
          ticker: pos.ticker,
          side: hedgeSide,
          hedgeBuyPrice,
          priceCents,
          reason: priceErr,
        });
        alerts.push({
          id: uuidv4(),
          severity: "warning",
          message: `Hedge skipped for ${formatTickerAssetAbbrev(pos.ticker)}: ${priceErr}`,
          timestamp: new Date().toISOString(),
        });
        return null;
      }
      const result = await getOrdersApi().createOrder({
        ticker: pos.ticker,
        side: hedgeSide,
        action: "buy" as const,
        count: Math.floor(targetContracts),
        client_order_id: clientId,
        time_in_force: "fill_or_kill" as const,
        ...(hedgeSide === "yes"
          ? { yes_price: priceCents }
          : { no_price: priceCents }),
      });

      if (result.data.order.status !== "executed") {
        alerts.push({
          id: uuidv4(),
          severity: "warning",
          message: `Hedge buy not filled for ${formatTickerAssetAbbrev(pos.ticker)}: ${result.data.order.status}`,
          timestamp: new Date().toISOString(),
        });
        return null;
      }
      orderId = result.data.order.order_id;
    } catch (err) {
      const detail = formatApiError(err);
      log.warn("Hedge buy failed", { ticker: pos.ticker, detail, ...apiErrorLogFields(err) });
      alerts.push({
        id: uuidv4(),
        severity: "warning",
        message: `Hedge buy failed for ${formatTickerAssetAbbrev(pos.ticker)}: ${detail}`,
        timestamp: new Date().toISOString(),
      });
      return null;
    }
  }

  const updatedPos: OpenPosition = {
    ...pos,
    ...(hedgeSide === "yes"
      ? {
          yesContracts: pos.yesContracts + targetContracts,
          yesPrice: hedgeBuyPrice,
          yesOrderId: orderId,
          yesClientOrderId: clientId,
        }
      : {
          noContracts: pos.noContracts + targetContracts,
          noPrice: hedgeBuyPrice,
          noOrderId: orderId,
          noClientOrderId: clientId,
        }),
    totalCost: pos.totalCost + hedgeTotalCost,
  };

  await savePosition(updatedPos);
  riskManager.removePosition(pos.ticker);
  riskManager.addPosition(updatedPos);
  await riskManager.recordTrade(hedgeTotalCost);

  const hedgeTrade: TradeRecord = {
    id: uuidv4(),
    ticker: pos.ticker,
    title: pos.title,
    strategy: "hedge",
    entryReason: `hedge: reversed ${holdingSide} → buy ${hedgeSide} (${targetContracts} @ $${hedgeBuyPrice.toFixed(2)})`,
    yesOrderId: hedgeSide === "yes" ? orderId : "",
    noOrderId: hedgeSide === "no" ? orderId : "",
    yesPrice: hedgeSide === "yes" ? hedgeBuyPrice : 0,
    noPrice: hedgeSide === "no" ? hedgeBuyPrice : 0,
    yesContracts: hedgeSide === "yes" ? targetContracts : 0,
    noContracts: hedgeSide === "no" ? targetContracts : 0,
    totalCost: hedgeTotalCost,
    totalFees: targetContracts * hedgeFee,
    edgePct: 0,
    status: "open",
    pnl: null,
    settledAt: null,
    marketCloseAt: null,
    createdAt: new Date().toISOString(),
  };

  await saveTrade(hedgeTrade);

  const impliedYesAsk =
    ob.bestNoBid && ob.bestNoBid.price > 0
      ? 1.0 - ob.bestNoBid.price
      : undefined;
  const impliedNoAsk =
    ob.bestYesBid && ob.bestYesBid.price > 0
      ? 1.0 - ob.bestYesBid.price
      : undefined;

  await recordActivity({
    kind: "hedge",
    ticker: pos.ticker,
    title: pos.title,
    tradeId: hedgeTrade.id,
    strategy: "hedge",
    reason: hedgeTrade.entryReason ?? "hedge",
    side: hedgeSide,
    contracts: targetContracts,
    price: hedgeBuyPrice,
    totalCost: hedgeTotalCost,
    totalFees: targetContracts * hedgeFee,
    context: {
      originalSide: holdingSide,
      priorTotalCost,
      newTotalCost: priorTotalCost + hedgeTotalCost,
      netProfitPctBefore,
      originalEntryReason: originalEntryReason ?? null,
      hedgeSizeMultiplier: config.exit.hedgeSizeMultiplier,
      impliedYesAsk,
      impliedNoAsk,
      breakEvenContracts,
      ...riskContext(riskManager),
    },
  });

  alerts.push({
    id: uuidv4(),
    severity: "info",
    message: `Hedge: bought ${targetContracts} ${hedgeSide.toUpperCase()} of ${formatTickerAssetAbbrev(pos.ticker)} @ $${hedgeBuyPrice.toFixed(2)} (cost $${hedgeTotalCost.toFixed(2)}) to offset ${holdingSide.toUpperCase()} loss`,
    timestamp: new Date().toISOString(),
  });

  return { contracts: targetContracts, cost: hedgeTotalCost };
}

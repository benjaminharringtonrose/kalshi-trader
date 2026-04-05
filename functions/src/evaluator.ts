import { config } from "./config";
import { marketContractVolume, marketEligibleForTrading, type MarketCandidate } from "./scanner";
import type { Signal, ScannedMarket, OpenPosition } from "./types";
import { createLogger } from "./logger";

const log = createLogger("evaluator");

const TAKER_FEE_RATE = 0.07;

function takerFeePerContract(priceDollars: number): number {
  return Math.ceil(TAKER_FEE_RATE * priceDollars * (1 - priceDollars) * 100) / 100;
}

export function evaluateCandidate(
  candidate: MarketCandidate,
  openPositions: OpenPosition[],
): { scanned: ScannedMarket; signal: Signal | null } {
  const { market, orderbook } = candidate;
  const { bestYesBid, bestNoBid } = orderbook;
  const title = market.yes_sub_title
    ? `${market.yes_sub_title} / ${market.no_sub_title}`
    : market.ticker;

  const volume = marketContractVolume(market);
  const closeTs = Math.floor(new Date(market.close_time).getTime() / 1000);

  const noSignal = (reason?: string): { scanned: ScannedMarket; signal: null } => {
    if (reason) log.debug(`No signal for ${market.ticker}: ${reason}`);
    return {
      scanned: {
        ticker: market.ticker,
        title,
        volume,
        closeTs,
        bestYesBid: bestYesBid?.price ?? 0,
        bestNoBid: bestNoBid?.price ?? 0,
        impliedYesAsk: bestNoBid ? 1.0 - bestNoBid.price : 1,
        impliedNoAsk: bestYesBid ? 1.0 - bestYesBid.price : 1,
        rawCost:
          bestYesBid && bestNoBid
            ? 1.0 - bestNoBid.price + (1.0 - bestYesBid.price)
            : 2,
        edgePct: 0,
        hasSignal: false,
      },
      signal: null,
    };
  };

  if (!bestYesBid || !bestNoBid) return noSignal("Missing orderbook side");
  if (!marketEligibleForTrading(market, Date.now())) {
    return noSignal(`Within ${config.signal.minMinutesAfterOpen}m of market open`);
  }
  if (bestYesBid.price <= 0 || bestNoBid.price <= 0) return noSignal("Zero-price bid");

  const closeMs = new Date(market.close_time).getTime();
  const minsUntil = (closeMs - Date.now()) / 60_000;
  if (Number.isFinite(minsUntil) && minsUntil > 0) {
    const minB = config.signal.minMinutesBeforeClose;
    if (minB > 0 && minsUntil < minB) {
      return noSignal(`Fewer than ${minB}m to close`);
    }
    const maxC = config.signal.maxMinutesToClose;
    if (maxC > 0 && minsUntil > maxC) {
      return noSignal(`More than ${maxC}m to close`);
    }
  }

  const impliedYesAsk = 1.0 - bestNoBid.price;
  const impliedNoAsk = 1.0 - bestYesBid.price;
  if (impliedYesAsk <= 0 || impliedNoAsk <= 0) return noSignal("Invalid implied ask");

  const minLeg = config.signal.minLegImpliedAsk;
  if (
    minLeg > 0 &&
    (impliedYesAsk < minLeg || impliedNoAsk < minLeg)
  ) {
    return noSignal(`Leg implied ask below ${minLeg}`);
  }

  const rawCost = impliedYesAsk + impliedNoAsk;
  const feeYes = takerFeePerContract(impliedYesAsk);
  const feeNo = takerFeePerContract(impliedNoAsk);
  const totalCostPerContract = rawCost + feeYes + feeNo;
  const edgePct = ((1.0 - totalCostPerContract) / 1.0) * 100;

  const scanned: ScannedMarket = {
    ticker: market.ticker,
    title,
    volume,
    closeTs,
    bestYesBid: bestYesBid.price,
    bestNoBid: bestNoBid.price,
    impliedYesAsk,
    impliedNoAsk,
    rawCost,
    edgePct,
    hasSignal: false,
  };

  if (edgePct < config.signal.minEdgePct) return { scanned, signal: null };

  const posSize = config.risk.maxPositionSize;
  const yesContractsNeeded = Math.floor(posSize / impliedYesAsk);
  const noContractsNeeded = Math.floor(posSize / impliedNoAsk);

  if (bestYesBid.count < noContractsNeeded) return noSignal("Insufficient YES bid depth");
  if (bestNoBid.count < yesContractsNeeded) return noSignal("Insufficient NO bid depth");
  if (openPositions.some((p) => p.ticker === market.ticker)) return noSignal("Already open");

  scanned.hasSignal = true;

  const signal: Signal = {
    ticker: market.ticker,
    title,
    bestYesBidPrice: bestYesBid.price,
    bestNoBidPrice: bestNoBid.price,
    impliedYesAsk,
    impliedNoAsk,
    takerFeeYes: feeYes,
    takerFeeNo: feeNo,
    totalCostPerContract,
    edgePct,
    yesDepth: bestNoBid.count,
    noDepth: bestYesBid.count,
    volume,
    detectedAt: new Date().toISOString(),
    marketCloseAt: market.close_time,
  };

  log.info("Arb signal detected", {
    ticker: market.ticker,
    edgePct: edgePct.toFixed(2),
  });

  return { scanned, signal };
}

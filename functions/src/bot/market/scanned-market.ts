import { marketContractVolume, type MarketCandidate } from "./scanner";
import type { ScannedMarket } from "../../types";

const TAKER_FEE_RATE = 0.07;

function takerFeePerContract(priceDollars: number): number {
  return (
    Math.ceil(TAKER_FEE_RATE * priceDollars * (1 - priceDollars) * 100) / 100
  );
}

/**
 * Builds a UI snapshot of orderbook-derived implied prices and informational
 * dual-leg edge % (after taker fees). Does not imply a trade signal.
 */
export function buildScannedMarket(candidate: MarketCandidate): ScannedMarket {
  const { market, orderbook } = candidate;
  const { bestYesBid, bestNoBid } = orderbook;
  const title = market.yes_sub_title
    ? `${market.yes_sub_title} / ${market.no_sub_title}`
    : market.ticker;

  const volume = marketContractVolume(market);
  const closeTs = Math.floor(new Date(market.close_time).getTime() / 1000);

  if (!bestYesBid || !bestNoBid) {
    return {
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
    };
  }

  if (bestYesBid.price <= 0 || bestNoBid.price <= 0) {
    return {
      ticker: market.ticker,
      title,
      volume,
      closeTs,
      bestYesBid: bestYesBid.price,
      bestNoBid: bestNoBid.price,
      impliedYesAsk: 1.0 - bestNoBid.price,
      impliedNoAsk: 1.0 - bestYesBid.price,
      rawCost: 1.0 - bestNoBid.price + (1.0 - bestYesBid.price),
      edgePct: 0,
      hasSignal: false,
    };
  }

  const impliedYesAsk = 1.0 - bestNoBid.price;
  const impliedNoAsk = 1.0 - bestYesBid.price;
  const rawCost = impliedYesAsk + impliedNoAsk;
  const feeYes = takerFeePerContract(impliedYesAsk);
  const feeNo = takerFeePerContract(impliedNoAsk);
  const totalCostPerContract = rawCost + feeYes + feeNo;
  const edgePct = (1.0 - totalCostPerContract) * 100;

  return {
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
}

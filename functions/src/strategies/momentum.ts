import type { Market } from "kalshi-typescript";
import { marketContractVolume, marketEligibleForTrading, type MarketCandidate } from "../scanner";
import { config } from "../config";
import type { OpenPosition, ParsedOrderbook, PriceSnapshot } from "../types";
import type { Strategy, StrategySignal } from "./types";
import { takerFeePerContract } from "./types";
import { impliedYesTrendStrength } from "./momentum-trend";
import { createLogger } from "../logger";

const log = createLogger("strategy:custom");
const STRATEGY_ID = "custom" as const;

const lastFavoriteSignalAt = new Map<string, number>();

function buildDirectionalSignal(
  market: Market,
  orderbook: ParsedOrderbook,
  side: "yes" | "no",
  edgePct: number,
  reason: string,
): StrategySignal | null {
  const mc = config.momentum;
  const { bestYesBid, bestNoBid } = orderbook;
  if (!bestYesBid || !bestNoBid) return null;

  const impliedYesAsk = 1.0 - bestNoBid.price;
  const impliedNoAsk = 1.0 - bestYesBid.price;
  if (impliedYesAsk <= 0 || impliedNoAsk <= 0) return null;

  const buyPrice = side === "yes" ? impliedYesAsk : impliedNoAsk;
  if (buyPrice > mc.maxEntryImpliedAsk || buyPrice < mc.minEntryImpliedAsk) {
    return null;
  }

  const counterDepth = side === "yes" ? bestNoBid.count : bestYesBid.count;
  if (counterDepth < mc.minCounterpartyDepth) return null;

  const fee = takerFeePerContract(buyPrice);
  const title = market.yes_sub_title
    ? `${market.yes_sub_title} / ${market.no_sub_title}`
    : market.ticker;
  const volume = marketContractVolume(market);

  log.info(`Custom signal (${reason})`, {
    ticker: market.ticker,
    side,
    edgePct: edgePct.toFixed(2),
  });

  return {
    strategy: STRATEGY_ID,
    tradeMode: "directional",
    side,
    ticker: market.ticker,
    title,
    bestYesBidPrice: bestYesBid.price,
    bestNoBidPrice: bestNoBid.price,
    impliedYesAsk,
    impliedNoAsk,
    takerFeeYes: side === "yes" ? fee : 0,
    takerFeeNo: side === "no" ? fee : 0,
    totalCostPerContract: buyPrice + fee,
    edgePct,
    yesDepth: bestNoBid.count,
    noDepth: bestYesBid.count,
    volume,
    detectedAt: new Date().toISOString(),
    marketCloseAt: market.close_time,
  };
}

export const custom: Strategy = {
  id: STRATEGY_ID,
  name: "Custom",
  description:
    "Directional book signals (tunable); exits manage risk. Not pure momentum.",

  evaluate(
    candidates: MarketCandidate[],
    openPositions: OpenPosition[],
    priceHistoryMap: Map<string, PriceSnapshot[]>,
  ): StrategySignal[] {
    const signals: StrategySignal[] = [];
    const mc = config.momentum;

    for (const { market, orderbook } of candidates) {
      const { bestYesBid, bestNoBid } = orderbook;
      if (!bestYesBid || !bestNoBid) continue;

      const ticker = market.ticker;
      if (openPositions.some((p) => p.ticker === ticker)) continue;
      if (!marketEligibleForTrading(market, Date.now())) continue;

      {
        const closeMs = new Date(market.close_time).getTime();
        const minsUntil = (closeMs - Date.now()) / 60_000;
        if (!Number.isFinite(minsUntil) || minsUntil <= 0) continue;
        const minB = config.signal.minMinutesBeforeClose;
        if (minB > 0 && minsUntil < minB) continue;
        const maxC = config.signal.maxMinutesToClose;
        if (maxC > 0 && minsUntil > maxC) continue;
      }

      const history = priceHistoryMap.get(ticker) ?? [];
      const impliedYesAsk = 1.0 - bestNoBid.price;
      const impliedNoAsk = 1.0 - bestYesBid.price;
      const dominance = Math.abs(impliedYesAsk - impliedNoAsk);

      const tryFavorite = (reason: string): boolean => {
        if (dominance < mc.openingMinDominance) return false;
        const side: "yes" | "no" =
          impliedYesAsk >= impliedNoAsk ? "yes" : "no";
        const buyPrice = side === "yes" ? impliedYesAsk : impliedNoAsk;
        const edgePct = (dominance / buyPrice) * 100;
        const sig = buildDirectionalSignal(market, orderbook, side, edgePct, reason);
        if (sig) {
          signals.push(sig);
          return true;
        }
        return false;
      };

      if (mc.alwaysOpenFavorite) {
        const now = Date.now();
        const last = lastFavoriteSignalAt.get(ticker) ?? 0;
        if (now - last >= mc.favoriteRetryCooldownMs) {
          lastFavoriteSignalAt.set(ticker, now);
          tryFavorite("favorite (always-open)");
        }
        continue;
      }

      if (mc.openingSnipeEnabled && history.length === 1) {
        if (tryFavorite("opening favorite")) continue;
      }

      const trend = impliedYesTrendStrength(
        history,
        mc.minSnapshots,
        mc.minPriceMove,
      );
      if (!trend) continue;

      let side: "yes" | "no" | null = null;
      if (trend.upStrength >= mc.minTrendStrength) side = "yes";
      else if (trend.downStrength >= mc.minTrendStrength) side = "no";
      if (!side) continue;

      if (impliedYesAsk <= 0 || impliedNoAsk <= 0) continue;

      const buyPrice = side === "yes" ? impliedYesAsk : impliedNoAsk;
      const recent = history.slice(-mc.minSnapshots);
      const priceDelta = Math.abs(
        recent[recent.length - 1]!.impliedYesAsk - recent[0]!.impliedYesAsk,
      );
      const edgePct = (priceDelta / buyPrice) * 100;
      if (edgePct < mc.minEdgePct) continue;

      const trendLabel =
        side === "yes"
          ? `trend up=${trend.upStrength.toFixed(2)}`
          : `trend dn=${trend.downStrength.toFixed(2)}`;
      const sig = buildDirectionalSignal(market, orderbook, side, edgePct, trendLabel);
      if (sig) signals.push(sig);
    }

    return signals;
  },
};

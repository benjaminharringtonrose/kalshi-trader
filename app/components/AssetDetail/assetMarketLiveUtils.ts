import type { ScannedMarket, Signal, TradeRecord } from "../../utils/types";
import { takerFeePerContract } from "../../utils/kalshiFees";
import {
  parseStrike,
  referenceStrikeForDistance,
} from "../LivePrices/utils";

export type PreviewSide = "yes" | "no";

export function pickPrimaryScannedMarket(
  markets: ScannedMarket[],
): ScannedMarket | null {
  if (markets.length === 0) return null;
  const withSignal = markets.filter((m) => m.hasSignal);
  const pool = withSignal.length > 0 ? withSignal : markets;
  return [...pool].sort((a, b) => b.volume - a.volume)[0] ?? null;
}

export function pickLatestSignalForPrefix(
  signals: Signal[],
  kalshiPrefix: string,
): Signal | null {
  const forPrefix = signals.filter((s) => s.ticker.startsWith(kalshiPrefix));
  if (forPrefix.length === 0) return null;
  return [...forPrefix].sort((a, b) =>
    b.detectedAt.localeCompare(a.detectedAt),
  )[0]!;
}

export function buildPreviewSignal(args: {
  market: ScannedMarket;
  side: PreviewSide;
  suggestedPositionSize: number;
  strategy?: string;
  entryRsi?: number | null;
  entrySpotMomentumPct?: number | null;
}): Signal {
  const { market, side, suggestedPositionSize, strategy, entryRsi, entrySpotMomentumPct } =
    args;
  const feeYes = takerFeePerContract(market.impliedYesAsk);
  const feeNo = takerFeePerContract(market.impliedNoAsk);
  const buyPrice = side === "yes" ? market.impliedYesAsk : market.impliedNoAsk;
  return {
    ticker: market.ticker,
    title: market.title,
    bestYesBidPrice: market.bestYesBid,
    bestNoBidPrice: market.bestNoBid,
    impliedYesAsk: market.impliedYesAsk,
    impliedNoAsk: market.impliedNoAsk,
    takerFeeYes: feeYes,
    takerFeeNo: feeNo,
    totalCostPerContract: market.rawCost + feeYes + feeNo,
    edgePct: market.edgePct,
    yesDepth: 0,
    noDepth: 0,
    volume: market.volume,
    detectedAt: new Date().toISOString(),
    marketCloseAt: new Date(market.closeTs * 1000).toISOString(),
    strategy: strategy ?? "asset_check_in",
    side,
    entryReason: "asset_detail_check_in",
    suggestedPositionSize,
    entryRsi: entryRsi ?? undefined,
    entrySpotMomentumPct: entrySpotMomentumPct ?? undefined,
  };
}

export function resolveStrikeForAsset(args: {
  kalshiPrefix: string;
  activeSignal: Signal | null;
  primaryMarket: ScannedMarket | null;
  scanned: ScannedMarket[];
  signals: Signal[];
  trades: TradeRecord[];
}): number | null {
  if (args.activeSignal) {
    const s = parseStrike(args.activeSignal.title);
    if (s !== null) return s;
  }
  if (args.primaryMarket) {
    const s = parseStrike(args.primaryMarket.title);
    if (s !== null) return s;
  }
  return referenceStrikeForDistance(
    args.kalshiPrefix,
    args.scanned,
    args.signals,
    args.trades,
  );
}

export function formatMinutesToClose(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "Closed";
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function isMarketSettled(closeTsSec: number, nowMs: number): boolean {
  return nowMs >= closeTsSec * 1000;
}

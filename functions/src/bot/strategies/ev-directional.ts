import type { Market } from "kalshi-typescript";
import {
  marketContractVolume,
  marketEligibleForNewEntriesAfterOpen,
} from "../market/scanner";
import {
  clampCheapEntryMaxAsk,
  clampImpliedAskOverride,
  config,
} from "../../config";
import type {
  OpenPosition,
  ParsedOrderbook,
  PriceSnapshot,
  TradeRecord,
  SpotSnapshot,
} from "../../types";
import type { Strategy, StrategySignal, StrategyContext } from "./types";
import { takerFeePerContract } from "./types";
import {
  impliedYesTrendStrength,
  type TrendResult,
} from "./momentum-trend";
import { BuyDeferralCode, BUY_DEFERRAL_CODE_COUNT } from "./buy-deferral-codes";
import { createLogger } from "../../utils/logger";
import {
  directionalSpotMomentumPct,
  yesRsiExhaustionMaxForTicker,
} from "../../utils/rsi-entry";
import { entryEmaCrossAligned } from "../../services/coinbase-service";
import type {
  MarketScope,
  RiskOverrides,
  RiskOverridesByMarket,
} from "../../persistence/firestore-persistence";

const log = createLogger("strategy:ev-directional");

function spotEntryFeaturesFromSnapshot(
  spot: SpotSnapshot,
  side: "yes" | "no",
): {
  entryRsi: number;
  entrySpotMomentumPct: number;
  entryVolumeTrend: number;
  entryAtrPct: number;
  entryEmaCrossAligned: number;
} {
  return {
    entryRsi: spot.rsi,
    entrySpotMomentumPct: directionalSpotMomentumPct(
      spot.spotMomentumPct,
      side,
    ),
    entryVolumeTrend: spot.volumeTrend,
    entryAtrPct:
      spot.spotPrice > 0 ? (spot.atr / spot.spotPrice) * 100 : 0,
    entryEmaCrossAligned: entryEmaCrossAligned(
      side === "yes",
      spot.emaCrossUp,
    ),
  };
}
const STRATEGY_ID = "custom" as const;

/** Combined YES+NO spread vs maxSpread: reject only if clearly above cap (avoids FP false rejects at boundary). */
const SPREAD_MAX_EPS = 1e-8;
const ET_HOUR_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  hourCycle: "h23",
});

export function currentEtHour(nowMs: number): number | null {
  const parts = ET_HOUR_FMT.formatToParts(new Date(nowMs));
  const raw = parts.find((p) => p.type === "hour")?.value;
  const h = raw !== undefined ? Number(raw) : NaN;
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : null;
}

/** Combined YES+NO implied asks minus 1 (legacy spread metric). */
export function combinedSpread(
  impliedYesAsk: number,
  impliedNoAsk: number,
): number {
  return impliedYesAsk + impliedNoAsk - 1.0;
}

/**
 * One-sided spread for the leg we buy: implied ask minus best bid on that contract.
 * YES: impliedYesAsk − bestYesBid; NO: impliedNoAsk − bestNoBid.
 */
export function directionalLegSpread(
  side: "yes" | "no",
  ob: ParsedOrderbook,
  impliedYesAsk: number,
  impliedNoAsk: number,
): number | null {
  const { bestYesBid, bestNoBid } = ob;
  if (!bestYesBid || !bestNoBid) return null;
  if (side === "yes") return impliedYesAsk - bestYesBid.price;
  return impliedNoAsk - bestNoBid.price;
}

function shortWindowTrendStats(history: PriceSnapshot[]): {
  displacement: number;
  volatility: number;
} {
  const recent = history.slice(-8);
  if (recent.length < 2) return { displacement: 0, volatility: 0 };
  const series = recent.map((s) => s.impliedYesAsk);
  const displacement = series[series.length - 1]! - series[0]!;
  const mean = series.reduce((sum, v) => sum + v, 0) / series.length;
  const variance =
    series.reduce((sum, v) => sum + (v - mean) ** 2, 0) / series.length;
  return { displacement, volatility: Math.sqrt(Math.max(0, variance)) };
}

export function minutesSinceMarketOpen(
  market: Market,
  nowMs: number,
): number | null {
  const raw = market.open_time;
  if (!raw?.trim()) return null;
  const t = new Date(raw).getTime();
  if (Number.isNaN(t)) return null;
  return (nowMs - t) / 60_000;
}

/** Skip this scan cycle; conditions may clear on the next engine tick. */
export function shouldDeferHighEdgeEarlyCycle(
  mc: typeof config.momentum,
  args: {
    edgePct: number;
    spreadVal: number;
    historyLen: number;
    openingSnipePath: boolean;
    market: Market;
    nowMs: number;
  },
): boolean {
  if (!mc.highEdgeDeferEnabled) return false;
  const minPct = mc.highEdgeDeferMinEdgePct;
  if (minPct <= 0) return false;
  if (args.edgePct < minPct) return false;
  const ageMin = minutesSinceMarketOpen(args.market, args.nowMs);
  if (ageMin === null || ageMin >= mc.highEdgeDeferMaxMarketAgeMinutes) {
    return false;
  }
  const spreadWide = args.spreadVal >= mc.highEdgeDeferMinSpread;
  const thinHistory =
    args.historyLen <=
    mc.minSnapshots + mc.highEdgeDeferThinHistoryExtraSnapshots;
  return spreadWide || thinHistory || args.openingSnipePath;
}

/**
 * Top-up only: block unless spot is far enough past strike in the trade direction.
 * Matches UI “% from strike”: ((spot − strike) / strike) * 100.
 */
export function topUpBlockedBySpotVsStrike(
  isTopUp: boolean,
  side: "yes" | "no",
  spot: SpotSnapshot | undefined,
  strikePrice: number | null,
  minAbsPct: number,
): boolean {
  if (!isTopUp || minAbsPct <= 0) return false;
  /* No strike/spot → cannot match dashboard “% from strike”; skip top-up. */
  if (!spot || strikePrice == null || strikePrice <= 0) return true;
  const distPct = ((spot.spotPrice - strikePrice) / strikePrice) * 100;
  if (side === "yes") return distPct < minAbsPct;
  return distPct > -minAbsPct;
}

function assetPrefix(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  return first.replace(/\d+[Mm]$/, "") || first;
}

function marketScopeFromTicker(ticker: string): MarketScope | null {
  const p = assetPrefix(ticker);
  if (
    p === "KXBTC" ||
    p === "KXETH" ||
    p === "KXSOL" ||
    p === "KXXRP" ||
    p === "KXDOGE" ||
    p === "KXBNB" ||
    p === "KXHYPE"
  ) {
    return p;
  }
  return null;
}

function withMarketOverrides(
  market: Market,
  ctx: StrategyContext,
): {
  signalCfg: typeof config.signal;
  momentumCfg: typeof config.momentum;
  riskCfg: typeof config.risk;
} {
  const scope = marketScopeFromTicker(market.ticker);
  const ov: RiskOverrides | undefined = scope
    ? ctx.marketOverridesByPrefix[scope]
    : undefined;
  if (!ov) {
    return {
      signalCfg: config.signal,
      momentumCfg: config.momentum,
      riskCfg: config.risk,
    };
  }
  let minEntryAsk: number | undefined;
  let maxEntryAsk: number | undefined;
  if (ov.minEntryImpliedAsk !== undefined)
    minEntryAsk = clampImpliedAskOverride(ov.minEntryImpliedAsk);
  if (ov.maxEntryImpliedAsk !== undefined)
    maxEntryAsk = clampImpliedAskOverride(ov.maxEntryImpliedAsk);
  if (
    minEntryAsk !== undefined &&
    maxEntryAsk !== undefined &&
    minEntryAsk > maxEntryAsk
  ) {
    maxEntryAsk = minEntryAsk;
  }
  return {
    signalCfg: {
      ...config.signal,
    },
    riskCfg: {
      ...config.risk,
      ...(ov.maxPositionSize !== undefined
        ? { maxPositionSize: ov.maxPositionSize }
        : {}),
      ...(ov.dailyLossLimit !== undefined
        ? { dailyLossLimit: ov.dailyLossLimit }
        : {}),
    },
    momentumCfg: {
      ...config.momentum,
      ...(ov.minStrikeDistancePct !== undefined
        ? { minStrikeDistancePct: ov.minStrikeDistancePct }
        : {}),
      ...(ov.maxSpread !== undefined ? { maxSpread: ov.maxSpread } : {}),
      ...(ov.maxDirectionalSpread !== undefined
        ? { maxDirectionalSpread: ov.maxDirectionalSpread }
        : {}),
      ...(ov.minDisplacement !== undefined
        ? { minDisplacement: ov.minDisplacement }
        : {}),
      ...(ov.minTrendStrength !== undefined
        ? { minTrendStrength: ov.minTrendStrength }
        : {}),
      ...(ov.volumeMinTrendForEntry !== undefined
        ? {
            volumeMinTrendForEntry: Math.max(
              0,
              Math.min(10, ov.volumeMinTrendForEntry),
            ),
          }
        : {}),
      ...(ov.topUpEnabled !== undefined
        ? { topUpEnabled: ov.topUpEnabled }
        : {}),
      ...(ov.topUpMinSpotVsStrikePct !== undefined
        ? { topUpMinSpotVsStrikePct: ov.topUpMinSpotVsStrikePct }
        : {}),
      ...(ov.topUpCooldownSec !== undefined
        ? { topUpCooldownMs: Math.round(ov.topUpCooldownSec * 1000) }
        : {}),
      ...(ov.topUpMinCyclesSinceOpen !== undefined
        ? { topUpMinCyclesSinceOpen: ov.topUpMinCyclesSinceOpen }
        : {}),
      ...(ov.topUpMinMinutesSinceFirstOpen !== undefined
        ? {
            topUpMinMsSinceFirstOpen: Math.round(
              ov.topUpMinMinutesSinceFirstOpen * 60_000,
            ),
          }
        : {}),
      ...(ov.topUpMaxCount !== undefined
        ? { topUpMaxCount: ov.topUpMaxCount }
        : {}),
      ...(ov.topUpEdgeMultiplier !== undefined
        ? { topUpEdgeMultiplier: ov.topUpEdgeMultiplier }
        : {}),
      ...(ov.topUpTrendMultiplier !== undefined
        ? { topUpTrendMultiplier: ov.topUpTrendMultiplier }
        : {}),
      ...(ov.topUpMaxMinutesToClose !== undefined
        ? { topUpMaxMinutesToClose: ov.topUpMaxMinutesToClose }
        : {}),
      ...(ov.highEdgeDeferEnabled !== undefined
        ? { highEdgeDeferEnabled: ov.highEdgeDeferEnabled }
        : {}),
      ...(ov.dualLegEdgeSelectionEnabled !== undefined
        ? { dualLegEdgeSelectionEnabled: ov.dualLegEdgeSelectionEnabled }
        : {}),
      ...(ov.highEdgeDeferMinEdgePct !== undefined
        ? { highEdgeDeferMinEdgePct: ov.highEdgeDeferMinEdgePct }
        : {}),
      ...(ov.highEdgeDeferMaxMarketAgeMinutes !== undefined
        ? {
            highEdgeDeferMaxMarketAgeMinutes:
              ov.highEdgeDeferMaxMarketAgeMinutes,
          }
        : {}),
      ...(ov.highEdgeDeferMinSpread !== undefined
        ? { highEdgeDeferMinSpread: ov.highEdgeDeferMinSpread }
        : {}),
      ...(ov.highEdgeDeferThinHistoryExtraSnapshots !== undefined
        ? {
            highEdgeDeferThinHistoryExtraSnapshots:
              ov.highEdgeDeferThinHistoryExtraSnapshots,
          }
        : {}),
      ...(ov.positionSizingMode !== undefined
        ? { positionSizingMode: ov.positionSizingMode }
        : {}),
      ...(ov.positionSizingTrendWeight !== undefined
        ? { positionSizingTrendWeight: ov.positionSizingTrendWeight }
        : {}),
      ...(ov.positionSizingSpreadRef !== undefined
        ? { positionSizingSpreadRef: ov.positionSizingSpreadRef }
        : {}),
      ...(minEntryAsk !== undefined ? { minEntryImpliedAsk: minEntryAsk } : {}),
      ...(maxEntryAsk !== undefined ? { maxEntryImpliedAsk: maxEntryAsk } : {}),
      ...(ov.cheapEntryMaxImpliedAsk !== undefined
        ? {
            cheapEntryMaxImpliedAsk: clampCheapEntryMaxAsk(
              ov.cheapEntryMaxImpliedAsk,
            ),
          }
        : {}),
      ...(ov.cheapEntryMinEdgeMultiplier !== undefined
        ? {
            cheapEntryMinEdgeMultiplier: Number.isFinite(
              ov.cheapEntryMinEdgeMultiplier,
            )
              ? Math.max(1e-6, ov.cheapEntryMinEdgeMultiplier)
              : config.momentum.cheapEntryMinEdgeMultiplier,
          }
        : {}),
      ...(ov.cheapEntryMinTrendStrengthMultiplier !== undefined
        ? {
            cheapEntryMinTrendStrengthMultiplier: Number.isFinite(
              ov.cheapEntryMinTrendStrengthMultiplier,
            )
              ? Math.max(1, ov.cheapEntryMinTrendStrengthMultiplier)
              : config.momentum.cheapEntryMinTrendStrengthMultiplier,
          }
        : {}),
    },
  };
}

/**
 * Per-ticker merged signal/momentum/risk config (global + optional market prefix overrides).
 * Used by the directional strategy so per-market Firestore overrides apply consistently.
 */
export function mergeStrategyConfigsForTicker(
  ticker: string,
  marketOverridesByPrefix: RiskOverridesByMarket,
): {
  signalCfg: typeof config.signal;
  momentumCfg: typeof config.momentum;
  riskCfg: typeof config.risk;
} {
  const market = { ticker } as Market;
  const ctx: StrategyContext = {
    candidates: [],
    openPositions: [],
    priceHistoryMap: new Map(),
    recentTrades: [],
    spotDataMap: new Map(),
    marketOverridesByPrefix,
    scanCount: 0,
  };
  return withMarketOverrides(market, ctx);
}

/** Single-sided entry direction; null for dual-leg / ambiguous records (ignored for cooldown). */
function directionalEntrySide(t: TradeRecord): "yes" | "no" | null {
  if (t.yesContracts > 0 && t.noContracts === 0) return "yes";
  if (t.noContracts > 0 && t.yesContracts === 0) return "no";
  return null;
}

/** True if we should skip this entry side: recent settled loss on same asset prefix *and* same direction. */
export function lossCooldownBlocksSide(
  recentTrades: TradeRecord[],
  ticker: string,
  side: "yes" | "no",
  cooldownMs: number,
): boolean {
  if (cooldownMs <= 0) return false;
  const prefix = assetPrefix(ticker);
  const now = Date.now();
  for (const t of recentTrades) {
    if (t.status !== "settled" || t.pnl === null || t.pnl >= 0) continue;
    if (assetPrefix(t.ticker) !== prefix) continue;
    const lostSide = directionalEntrySide(t);
    if (lostSide === null || lostSide !== side) continue;
    const settledMs = t.settledAt ? new Date(t.settledAt).getTime() : 0;
    if (now - settledMs < cooldownMs) return true;
  }
  return false;
}

interface SpotEdgeInputs {
  spot: SpotSnapshot;
  strikePrice: number;
}

export function computeEvEdge(
  side: "yes" | "no",
  impliedYesAsk: number,
  impliedNoAsk: number,
  yesDepth: number,
  noDepth: number,
  trendStrength: number,
  mc: typeof config.momentum,
  spotInputs?: SpotEdgeInputs,
): { edgePct: number; adjustedProb: number } {
  const yesBid = 1.0 - impliedNoAsk;
  const mid = (impliedYesAsk + yesBid) / 2;

  const totalDepth = yesDepth + noDepth;
  const depthRatio = totalDepth > 0 ? yesDepth / totalDepth : 0.5;
  const depthAdj = (depthRatio - 0.5) * mc.depthWeight;

  const momentumAdj = trendStrength * mc.probBoostPerStrength;
  const directedMomentum = side === "yes" ? momentumAdj : -momentumAdj;

  let spotAdj = 0;
  if (spotInputs && spotInputs.spot.atr > 0) {
    const { spot, strikePrice } = spotInputs;
    const rawDist = (spot.spotPrice - strikePrice) / strikePrice;
    const atrScale = spot.atr > 0 ? spot.atr * 3 : 1;
    const normalizedDist = Math.max(
      -1,
      Math.min(1, (spot.spotPrice - strikePrice) / atrScale),
    );

    const distAdj = normalizedDist * mc.spotDistanceWeight;
    spotAdj += side === "yes" ? distAdj : -distAdj;

    const vwm = spot.volumeWeightedMomentumPct;
    const spotDir = vwm > 0 ? "yes" : vwm < 0 ? "no" : null;
    if (spotDir === side) {
      spotAdj += Math.abs(vwm / 100) * mc.spotMomentumWeight;
    }

    const kalshiMoveImplied = Math.abs(impliedYesAsk - 0.5);
    const spotMovePct = Math.abs(rawDist);
    if (spotMovePct > 0.002 && kalshiMoveImplied < spotMovePct * 0.5) {
      spotAdj += 0.02;
    }
  }

  const adjustedProb = Math.max(
    0.01,
    Math.min(0.99, mid + depthAdj + directedMomentum + spotAdj),
  );

  const buyPrice = side === "yes" ? impliedYesAsk : impliedNoAsk;
  const fee = takerFeePerContract(buyPrice);
  const cost = buyPrice + fee;
  const winProb = side === "yes" ? adjustedProb : 1.0 - adjustedProb;
  const ev = winProb * (1.0 - cost) - (1.0 - winProb) * cost;
  const edgePct = cost > 0 ? (ev / cost) * 100 : 0;

  return { edgePct, adjustedProb };
}

export function computeConvictionSize(
  edgePct: number,
  minEdge: number,
  minSize: number,
  maxSize: number,
  atrFactor?: number,
): number {
  const scale = Math.min(1, Math.max(0, (edgePct - minEdge) / 20));
  let size = minSize + scale * (maxSize - minSize);
  if (atrFactor !== undefined && atrFactor > 0) {
    size *= Math.max(0.3, 1.0 / (1.0 + atrFactor));
  }
  return Math.round(size);
}

function applyAtrShrink(size: number, atrFactor: number | undefined): number {
  if (atrFactor !== undefined && atrFactor > 0) {
    return size * Math.max(0.3, 1.0 / (1.0 + atrFactor));
  }
  return size;
}

/**
 * Position size: legacy edge-based scaling, or `trend_spread` (trend strength + inverse combined spread).
 * Edge still gates entries via `minEdge`; this only chooses contracts between min and max.
 */
export function resolvePositionSize(
  mc: typeof config.momentum,
  edgePct: number,
  strength: number,
  spreadVal: number,
  minSize: number,
  maxSize: number,
  atrFactor?: number,
): number {
  if (mc.positionSizingMode !== "trend_spread") {
    return computeConvictionSize(
      edgePct,
      mc.minEdgePct,
      minSize,
      maxSize,
      atrFactor,
    );
  }
  const tw = Math.min(1, Math.max(0, mc.positionSizingTrendWeight));
  const sw = 1 - tw;
  const trendFactor = Math.min(1, Math.max(0, strength));
  const spreadRefEff =
    mc.maxSpread > 0 ? mc.maxSpread : mc.positionSizingSpreadRef;
  const denom = Math.max(spreadRefEff, 1e-9);
  const spreadFactor = Math.min(1, Math.max(0, 1 - spreadVal / denom));
  const scale = tw * trendFactor + sw * spreadFactor;
  const raw = minSize + scale * (maxSize - minSize);
  return Math.round(applyAtrShrink(raw, atrFactor));
}

function getStrikePrice(market: Market): number | null {
  const m = market as unknown as { floor_strike?: number | null };
  const strike = m.floor_strike;
  if (typeof strike === "number" && Number.isFinite(strike) && strike > 0) {
    return strike;
  }
  return null;
}

function marketHasTbdTargetTitle(market: Market): boolean {
  const yes = (market.yes_sub_title ?? "").trim();
  const no = (market.no_sub_title ?? "").trim();
  const combined = yes && no ? `${yes} / ${no}` : `${yes} ${no}`.trim();
  if (!combined) return false;
  if (/target\s*price\s*:\s*tbd/i.test(combined)) return true;
  if (/\babove\s+tbd\b/i.test(combined)) return true;
  return false;
}

/** Effective min strike distance (% points): fixed `minStrikeDistancePct`. */
export function resolveMinStrikeDistancePct(
  mc: typeof config.momentum,
): {
  threshold: number;
} {
  return { threshold: mc.minStrikeDistancePct };
}

export type LegScore = {
  side: "yes" | "no";
  eligible: boolean;
  edgePct: number;
  strength: number;
  rejectCode?: BuyDeferralCode;
  rejectReason?: string;
  buildBlock?: string;
};

/** First failing build precheck for the chosen leg (price band, depth, spread). */
export function directionalSignalBlockReason(
  orderbook: ParsedOrderbook,
  mc: typeof config.momentum,
  side: "yes" | "no",
): string | null {
  const { bestYesBid, bestNoBid } = orderbook;
  if (!bestYesBid || !bestNoBid) return "missing best bid(s)";

  const impliedYesAsk = 1.0 - bestNoBid.price;
  const impliedNoAsk = 1.0 - bestYesBid.price;
  if (impliedYesAsk <= 0 || impliedNoAsk <= 0) {
    return "invalid implied ask (non-positive)";
  }

  const buyPrice = side === "yes" ? impliedYesAsk : impliedNoAsk;
  if (buyPrice > mc.maxEntryImpliedAsk) {
    return `buyPrice ${buyPrice.toFixed(4)} above maxEntryImpliedAsk ${mc.maxEntryImpliedAsk}`;
  }
  if (buyPrice < mc.minEntryImpliedAsk) {
    return `buyPrice ${buyPrice.toFixed(4)} below minEntryImpliedAsk ${mc.minEntryImpliedAsk}`;
  }

  const counterDepth = side === "yes" ? bestNoBid.count : bestYesBid.count;
  if (counterDepth < mc.minCounterpartyDepth) {
    return `counterparty depth ${counterDepth} below min ${mc.minCounterpartyDepth}`;
  }

  const spreadCombined = combinedSpread(impliedYesAsk, impliedNoAsk);
  const legSpread = directionalLegSpread(
    side,
    orderbook,
    impliedYesAsk,
    impliedNoAsk,
  );
  if (legSpread === null) return "directional leg spread unavailable";

  if (mc.maxDirectionalSpread > 0) {
    if (legSpread - mc.maxDirectionalSpread > SPREAD_MAX_EPS) {
      return `leg spread ${legSpread.toFixed(4)} above maxDirectionalSpread ${mc.maxDirectionalSpread}`;
    }
  } else if (
    mc.maxSpread > 0 &&
    spreadCombined - mc.maxSpread > SPREAD_MAX_EPS
  ) {
    return `combined spread ${spreadCombined.toFixed(4)} above maxSpread ${mc.maxSpread}`;
  }

  return null;
}

export interface ScoreLegCandidateArgs {
  side: "yes" | "no";
  trend: TrendResult;
  minTrend: number;
  mc: typeof config.momentum;
  orderbook: ParsedOrderbook;
  impliedYesAsk: number;
  impliedNoAsk: number;
  yesDepth: number;
  noDepth: number;
  spreadVal: number;
  spot: SpotSnapshot | undefined;
  strikePrice: number | null;
  strikeThresholdEff: number;
  spotInputs: SpotEdgeInputs | undefined;
  recentTrades: TradeRecord[];
  ticker: string;
  isTopUp: boolean;
  market: Market;
  historyLen: number;
  nowMs: number;
}

export function scoreLegCandidate(args: ScoreLegCandidateArgs): LegScore {
  const {
    side,
    trend,
    minTrend,
    mc,
    orderbook,
    impliedYesAsk,
    impliedNoAsk,
    yesDepth,
    noDepth,
    spreadVal,
    spot,
    strikePrice,
    strikeThresholdEff,
    spotInputs,
    recentTrades,
    ticker,
    isTopUp,
    market,
    historyLen,
    nowMs,
  } = args;

  const strength =
    side === "yes" ? trend.upStrength : trend.downStrength;
  let eligible = true;
  let rejectCode: BuyDeferralCode | undefined;
  let rejectReason: string | undefined;
  let buildBlock: string | undefined;

  const fail = (code: BuyDeferralCode, reason: string): void => {
    if (!eligible) return;
    eligible = false;
    rejectCode = code;
    rejectReason = reason;
  };

  if (side === "yes") {
    if (strength < minTrend) {
      fail(
        BuyDeferralCode.TrendStrengthBelowThreshold,
        "trend strength below threshold for YES",
      );
    }
    if (trend.displacement < 0) {
      fail(
        BuyDeferralCode.DirectionVsDisplacementMismatch,
        "displacement disagrees with YES",
      );
    }
  } else {
    if (strength < minTrend) {
      fail(
        BuyDeferralCode.TrendStrengthBelowThreshold,
        "trend strength below threshold for NO",
      );
    }
    if (trend.displacement > 0) {
      fail(
        BuyDeferralCode.DirectionVsDisplacementMismatch,
        "displacement disagrees with NO",
      );
    }
  }

  if (spot && strikePrice && strikeThresholdEff > 0) {
    const distPct = ((spot.spotPrice - strikePrice) / strikePrice) * 100;
    const required =
      side === "yes" ? strikeThresholdEff : -strikeThresholdEff;
    if (side === "yes" ? distPct < required : distPct > required) {
      fail(BuyDeferralCode.MinStrikeDistanceNotMet, "min strike distance not met");
    }
  }

  if (
    topUpBlockedBySpotVsStrike(
      isTopUp,
      side,
      spot,
      strikePrice,
      mc.topUpMinSpotVsStrikePct,
    )
  ) {
    fail(BuyDeferralCode.TopUpSpotVsStrikeGate, "top-up spot vs strike gate");
  }

  if (lossCooldownBlocksSide(recentTrades, ticker, side, mc.lossCooldownMs)) {
    fail(
      BuyDeferralCode.LossCooldownAfterPriorLoss,
      "loss cooldown after prior loss",
    );
  }

  if (mc.spotConfirmationRequired && spot) {
    const spotDir =
      spot.spotMomentumPct > 0
        ? "yes"
        : spot.spotMomentumPct < 0
          ? "no"
          : null;
    if (spotDir !== null && spotDir !== side) {
      fail(
        BuyDeferralCode.SpotMomentumConfirmationFailed,
        "spot momentum confirmation failed",
      );
    }
  }

  if (spot && mc.rsiExhaustionGateEnabled && mc.rsiExhaustionMaxEntry > 0) {
    const yesRsiCap = yesRsiExhaustionMaxForTicker(
      ticker,
      mc.rsiExhaustionMaxEntry,
      mc.rsiExhaustionMaxEntry15mYes,
    );
    if (side === "yes" && spot.rsi > yesRsiCap) {
      fail(BuyDeferralCode.RsiExhaustionYes, "RSI exhaustion (YES side)");
    }
    if (side === "no" && spot.rsi < 100 - mc.rsiExhaustionMaxEntry) {
      fail(BuyDeferralCode.RsiExhaustionNo, "RSI exhaustion (NO side)");
    }
  }

  if (spot && mc.emaCrossConfirmEnabled) {
    if (
      (side === "yes" && !spot.emaCrossUp) ||
      (side === "no" && spot.emaCrossUp)
    ) {
      fail(
        BuyDeferralCode.EmaCrossConfirmationFailed,
        "EMA cross confirmation failed",
      );
    }
  }

  const buyPrice = side === "yes" ? impliedYesAsk : impliedNoAsk;
  if (
    mc.cheapEntryMaxImpliedAsk > 0 &&
    buyPrice < mc.cheapEntryMaxImpliedAsk &&
    mc.cheapEntryMinTrendStrengthMultiplier > 1 &&
    strength < minTrend * mc.cheapEntryMinTrendStrengthMultiplier
  ) {
    fail(
      BuyDeferralCode.CheapEntryTrendStrengthTooWeak,
      "cheap entry: trend strength too weak vs multiplier",
    );
  }

  const block = directionalSignalBlockReason(orderbook, mc, side);
  if (block) {
    buildBlock = block;
    fail(BuyDeferralCode.BuildDirectionalSignalFailed, block);
  }

  const { edgePct } = computeEvEdge(
    side,
    impliedYesAsk,
    impliedNoAsk,
    yesDepth,
    noDepth,
    strength,
    mc,
    spotInputs,
  );

  let minEdge = isTopUp
    ? mc.minEdgePct * mc.topUpEdgeMultiplier
    : mc.minEdgePct;
  if (
    mc.cheapEntryMaxImpliedAsk > 0 &&
    buyPrice < mc.cheapEntryMaxImpliedAsk
  ) {
    minEdge *= mc.cheapEntryMinEdgeMultiplier;
  }
  if (edgePct < minEdge) {
    fail(BuyDeferralCode.EdgeTooLow, "edge too low");
  }

  if (
    shouldDeferHighEdgeEarlyCycle(mc, {
      edgePct,
      spreadVal,
      historyLen,
      openingSnipePath: false,
      market,
      nowMs,
    })
  ) {
    fail(
      BuyDeferralCode.HighEdgeEarlyMarketDefer,
      "high-edge early-market defer",
    );
  }

  return {
    side,
    eligible,
    edgePct,
    strength,
    rejectCode,
    rejectReason,
    buildBlock,
  };
}

/** Pick the eligible leg with highest edge; tie-break on trend strength. */
export function pickBestLeg(
  yesScore: LegScore,
  noScore: LegScore,
): LegScore | null {
  const candidates = [yesScore, noScore].filter((s) => s.eligible);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    if (b.edgePct !== a.edgePct) return b.edgePct - a.edgePct;
    return b.strength - a.strength;
  });
  return candidates[0] ?? null;
}

function dualLegRejectExtraFields(
  yesScore: LegScore,
  noScore: LegScore,
  minTrend: number,
): Record<string, string> {
  const mentionsTrendStrength = (reason: string | undefined) =>
    reason != null && reason.includes("trend strength");
  if (
    !mentionsTrendStrength(yesScore.rejectReason) &&
    !mentionsTrendStrength(noScore.rejectReason)
  ) {
    return {};
  }
  return {
    strengthYes: yesScore.strength.toFixed(3),
    strengthNo: noScore.strength.toFixed(3),
    minTrendStrength: minTrend.toFixed(3),
  };
}

function buildDirectionalSignal(
  market: Market,
  orderbook: ParsedOrderbook,
  mc: typeof config.momentum,
  side: "yes" | "no",
  edgePct: number,
  reason: string,
  sizingStrength: number,
  suggestedPositionSize?: number,
  topUp?: boolean,
  entryFeatures?: {
    trendDisplacement?: number;
    trendVolatility?: number;
    spotVsStrikePct?: number;
    trendUpStrength?: number;
    trendDownStrength?: number;
    entryRsi?: number;
    entrySpotMomentumPct?: number;
    entryVolumeTrend?: number;
    entryAtrPct?: number;
    entryEmaCrossAligned?: number;
  },
): StrategySignal | null {
  const block = directionalSignalBlockReason(orderbook, mc, side);
  if (block) return null;

  const { bestYesBid, bestNoBid } = orderbook;
  const impliedYesAsk = 1.0 - bestNoBid!.price;
  const impliedNoAsk = 1.0 - bestYesBid!.price;
  const buyPrice = side === "yes" ? impliedYesAsk : impliedNoAsk;

  const spreadCombined = combinedSpread(impliedYesAsk, impliedNoAsk);
  const legSpread = directionalLegSpread(
    side,
    orderbook,
    impliedYesAsk,
    impliedNoAsk,
  )!;

  const fee = takerFeePerContract(buyPrice);
  const title = market.yes_sub_title
    ? `${market.yes_sub_title} / ${market.no_sub_title}`
    : market.ticker;
  const volume = marketContractVolume(market);

  log.info(`Custom signal (${reason})`, {
    ticker: market.ticker,
    side,
    edgePct: edgePct.toFixed(2),
    spreadCombined: spreadCombined.toFixed(3),
    ...(mc.maxDirectionalSpread > 0
      ? {
          legSpread: legSpread.toFixed(3),
          maxDirectionalSpread: mc.maxDirectionalSpread,
        }
      : { spread: spreadCombined.toFixed(3) }),
  });

  return {
    strategy: STRATEGY_ID,
    tradeMode: "directional",
    side,
    ticker: market.ticker,
    title,
    bestYesBidPrice: bestYesBid!.price,
    bestNoBidPrice: bestNoBid!.price,
    impliedYesAsk,
    impliedNoAsk,
    takerFeeYes: side === "yes" ? fee : 0,
    takerFeeNo: side === "no" ? fee : 0,
    totalCostPerContract: buyPrice + fee,
    edgePct,
    yesDepth: bestNoBid!.count,
    noDepth: bestYesBid!.count,
    volume,
    detectedAt: new Date().toISOString(),
    marketCloseAt: market.close_time,
    entryReason: reason,
    suggestedPositionSize,
    isTopUp: topUp ?? false,
    sizingStrength,
    combinedSpreadAtEntry: spreadCombined,
    directionalSpreadAtEntry: legSpread,
    entryTrendDisplacement: entryFeatures?.trendDisplacement,
    entryTrendVolatility: entryFeatures?.trendVolatility,
    entrySpotVsStrikePct: entryFeatures?.spotVsStrikePct,
    entryTrendUpStrength: entryFeatures?.trendUpStrength,
    entryTrendDownStrength: entryFeatures?.trendDownStrength,
    entryRsi: entryFeatures?.entryRsi,
    entrySpotMomentumPct: entryFeatures?.entrySpotMomentumPct,
    entryVolumeTrend: entryFeatures?.entryVolumeTrend,
    entryAtrPct: entryFeatures?.entryAtrPct,
    entryEmaCrossAligned: entryFeatures?.entryEmaCrossAligned,
  };
}

export const custom: Strategy = {
  id: STRATEGY_ID,
  name: "Custom",
  description:
    "EV-based directional signals with spread, depth, displacement, and Coinbase spot when configured. Conviction-scaled sizing.",

  evaluate(ctx: StrategyContext): StrategySignal[] {
    const {
      candidates,
      openPositions,
      priceHistoryMap,
      recentTrades,
      spotDataMap,
    } = ctx;
    const signals: StrategySignal[] = [];

    const skipped = {
      noBook: 0,
      tbdTitle: 0,
      open: 0,
      topUpTooSoon: 0,
      topUpCloseWindow: 0,
      ineligible: 0,
      ttc: 0,
      hourDisabled: 0,
      cooldown: 0,
      spread: 0,
      noTrend: 0,
      lowDisp: 0,
      noDirection: 0,
      dirDispMismatch: 0,
      lowEdge: 0,
      buildFail: 0,
      spotConfirm: 0,
      strikeDistance: 0,
      rsiExhaustion: 0,
      volumeDecline: 0,
      emaCrossFail: 0,
      topUpVsStrike: 0,
      cheapEntryWeakTrend: 0,
      highEdgeEarlyDefer: 0,
      invalidImplied: 0,
      dualLegNoEligible: 0,
    };
    const logBuyDeferral = (
      ticker: string,
      code: BuyDeferralCode,
      reason: string,
      fields?: Record<string, unknown>,
    ): void => {
      log.warn(
        `[BUY-DEFERRAL-REASON] ${ticker} (${code}/${BUY_DEFERRAL_CODE_COUNT}) ${reason}`,
        fields,
      );
    };
    let evaluated = 0;

    for (const { market, orderbook } of candidates) {
      const ticker = market.ticker;
      const { signalCfg, momentumCfg, riskCfg } = withMarketOverrides(
        market,
        ctx,
      );
      const mc = momentumCfg;
      const nowMs = Date.now();
      const { bestYesBid, bestNoBid } = orderbook;
      if (!bestYesBid || !bestNoBid) {
        skipped.noBook++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.MissingBestBids,
          "missing best bid(s)",
        );
        continue;
      }

      const closeMs = new Date(market.close_time).getTime();
      const minsUntil = (closeMs - nowMs) / 60_000;

      const existingPos = openPositions.find((p) => p.ticker === ticker);
      let isTopUp = false;
      if (existingPos) {
        if (!mc.topUpEnabled) {
          skipped.open++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.PositionOpenTopUpDisabled,
            "position already open and top-up disabled",
          );
          continue;
        }
        const topUps = existingPos.topUpCount ?? 0;
        if (topUps >= mc.topUpMaxCount) {
          skipped.open++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.TopUpMaxCountReached,
            "top-up max count reached",
            {
              topUps,
              max: mc.topUpMaxCount,
            },
          );
          continue;
        }
        const msSinceFirstOpen =
          Date.now() - new Date(existingPos.openedAt).getTime();
        const atScan = existingPos.openedAtScanCount;
        const cyclesSinceOpen = atScan != null ? ctx.scanCount - atScan : 0;
        const cyclesOk =
          atScan != null && cyclesSinceOpen >= mc.topUpMinCyclesSinceOpen;
        const timeSinceFirstOk =
          msSinceFirstOpen >= mc.topUpMinMsSinceFirstOpen;
        if (!cyclesOk && !timeSinceFirstOk) {
          skipped.topUpTooSoon++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.TopUpTooSoon,
            "top-up too soon",
            {
              cyclesSinceOpen,
              minCycles: mc.topUpMinCyclesSinceOpen,
              msSinceFirstOpen,
              minMsSinceFirstOpen: mc.topUpMinMsSinceFirstOpen,
            },
          );
          continue;
        }
        if (
          mc.topUpMaxMinutesToClose > 0 &&
          Number.isFinite(minsUntil) &&
          minsUntil > mc.topUpMaxMinutesToClose
        ) {
          skipped.topUpCloseWindow++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.TopUpOutsideCloseWindow,
            "top-up outside close window",
            {
              minsUntil,
              maxMinutesToClose: mc.topUpMaxMinutesToClose,
            },
          );
          continue;
        }
        const lastEntry = existingPos.lastEntryAt ?? existingPos.openedAt;
        if (Date.now() - new Date(lastEntry).getTime() < mc.topUpCooldownMs) {
          skipped.cooldown++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.TopUpCooldownActive,
            "top-up cooldown active",
            {
              topUpCooldownMs: mc.topUpCooldownMs,
            },
          );
          continue;
        }
        const holdingSide: "yes" | "no" =
          existingPos.yesContracts > 0 ? "yes" : "no";
        const candidateSide: "yes" | "no" =
          1.0 - bestNoBid.price >= 1.0 - bestYesBid.price ? "yes" : "no";
        if (holdingSide !== candidateSide) {
          skipped.open++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.TopUpSideMismatch,
            "top-up side mismatch",
            {
              holdingSide,
              candidateSide,
            },
          );
          continue;
        }
        isTopUp = true;
      }
      if (
        !marketEligibleForNewEntriesAfterOpen(
          market.open_time,
          nowMs,
          signalCfg.minMinutesAfterOpen,
        )
      ) {
        skipped.ineligible++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.MarketNotEligibleTradingWindow,
          "market not eligible for trading window",
        );
        continue;
      }

      {
        if (!Number.isFinite(minsUntil) || minsUntil <= 0) {
          skipped.ttc++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.InvalidMinutesToClose,
            "invalid minutes-to-close",
            { minsUntil },
          );
          continue;
        }
        const minB = signalCfg.minMinutesBeforeClose;
        if (minB > 0 && minsUntil < minB) {
          skipped.ttc++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.TooCloseToMarketClose,
            "too close to market close",
            {
              minsUntil,
              minMinutesBeforeClose: minB,
            },
          );
          continue;
        }
        const maxC = signalCfg.maxMinutesToClose;
        if (maxC > 0 && minsUntil > maxC) {
          skipped.ttc++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.TooFarFromMarketClose,
            "too far from market close",
            {
              minsUntil,
              maxMinutesToClose: maxC,
            },
          );
          continue;
        }
      }

      const hourEt = currentEtHour(nowMs);
      const toggledHourEt =
        hourEt !== null && signalCfg.disabledEntryHoursEt.includes(hourEt);
      const strictHoursActive =
        toggledHourEt && signalCfg.entryHoursStrictModeEnabled;
      if (toggledHourEt && !strictHoursActive) {
        skipped.hourDisabled++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.EntryHourDisabledEt,
          "entry hour disabled (ET)",
          {
            hourEt,
            disabledEntryHoursEt: signalCfg.disabledEntryHoursEt,
          },
        );
        continue;
      }

      const impliedYesAsk = 1.0 - bestNoBid.price;
      const impliedNoAsk = 1.0 - bestYesBid.price;

      const spreadVal = combinedSpread(impliedYesAsk, impliedNoAsk);

      if (mc.maxDirectionalSpread > 0) {
        const legY = impliedYesAsk - bestYesBid.price;
        const legN = impliedNoAsk - bestNoBid.price;
        const minLeg = Math.min(legY, legN);
        if (minLeg - mc.maxDirectionalSpread > SPREAD_MAX_EPS) {
          skipped.spread++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.DirectionalSpreadTooWideBothLegs,
            `directional spread too wide on both legs (yesLeg=${legY.toFixed(4)} noLeg=${legN.toFixed(4)} max=${mc.maxDirectionalSpread.toFixed(4)})`,
            {
              legSpreadYes: legY.toFixed(4),
              legSpreadNo: legN.toFixed(4),
              combinedSpread: spreadVal.toFixed(4),
              maxDirectionalSpread: mc.maxDirectionalSpread,
            },
          );
          continue;
        }
      } else if (
        mc.maxSpread > 0 &&
        spreadVal - mc.maxSpread > SPREAD_MAX_EPS
      ) {
        skipped.spread++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.CombinedSpreadTooWide,
          `spread too wide (spread=${spreadVal.toFixed(4)} max=${mc.maxSpread.toFixed(4)})`,
          {
            spread: spreadVal.toFixed(4),
            maxSpread: mc.maxSpread,
          },
        );
        continue;
      }

      const history = priceHistoryMap.get(ticker) ?? [];
      const trendStats = shortWindowTrendStats(history);
      const dominance = Math.abs(impliedYesAsk - impliedNoAsk);
      const yesDepth = bestNoBid.count;
      const noDepth = bestYesBid.count;

      const prefix = assetPrefix(ticker);
      const spot = spotDataMap.get(prefix);
      const strikePrice = getStrikePrice(market);
      const spotInputs: SpotEdgeInputs | undefined =
        spot && strikePrice ? { spot, strikePrice } : undefined;
      const spotVsStrikePct =
        spot && strikePrice && strikePrice > 0
          ? ((spot.spotPrice - strikePrice) / strikePrice) * 100
          : undefined;

      const tryFavorite = (
        reason: string,
        fromOpeningSnipe: boolean,
      ): boolean => {
        if (dominance < mc.openingMinDominance) {
          logBuyDeferral(
            ticker,
            BuyDeferralCode.OpeningDominanceTooLow,
            `${reason}: dominance too low`,
            {
              dominance: dominance.toFixed(4),
              minDominance: mc.openingMinDominance,
            },
          );
          return false;
        }
        const side: "yes" | "no" = impliedYesAsk >= impliedNoAsk ? "yes" : "no";
        const strikeDist = resolveMinStrikeDistancePct(mc);
        const strikeThresholdEff = strictHoursActive
          ? Math.max(
              strikeDist.threshold,
              signalCfg.entryHoursStrictMinStrikeDistancePct,
            )
          : strikeDist.threshold;
        if (spot && strikePrice && strikeThresholdEff > 0) {
          const distPct = ((spot.spotPrice - strikePrice) / strikePrice) * 100;
          const required =
            side === "yes" ? strikeThresholdEff : -strikeThresholdEff;
          if (side === "yes" ? distPct < required : distPct > required) {
            skipped.strikeDistance++;
            logBuyDeferral(
              ticker,
              BuyDeferralCode.OpeningMinStrikeDistanceNotMet,
              `${reason}: min strike distance not met`,
              {
                side,
                distPct: distPct.toFixed(4),
                required,
                minStrikeDistancePct: mc.minStrikeDistancePct,
                strictEntryHoursModeEnabled:
                  signalCfg.entryHoursStrictModeEnabled,
                strictEntryHoursApplied: strictHoursActive,
                strictEntryHoursMinStrikeDistancePct:
                  signalCfg.entryHoursStrictMinStrikeDistancePct,
                strictHourEt: hourEt ?? undefined,
              },
            );
            return false;
          }
        }
        if (
          topUpBlockedBySpotVsStrike(
            isTopUp,
            side,
            spot,
            strikePrice,
            mc.topUpMinSpotVsStrikePct,
          )
        ) {
          skipped.topUpVsStrike++;
          const distPctTop =
            spot && strikePrice != null && strikePrice > 0
              ? ((spot.spotPrice - strikePrice) / strikePrice) * 100
              : null;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.OpeningTopUpSpotVsStrikeGate,
            `${reason}: top-up spot vs strike gate`,
            {
              side,
              isTopUp,
              distPct: distPctTop !== null ? distPctTop.toFixed(4) : undefined,
              minSpotVsStrikePct: mc.topUpMinSpotVsStrikePct,
            },
          );
          return false;
        }
        if (
          lossCooldownBlocksSide(recentTrades, ticker, side, mc.lossCooldownMs)
        ) {
          skipped.cooldown++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.OpeningLossCooldown,
            `${reason}: loss cooldown after prior loss`,
            {
              side,
              lossCooldownMs: mc.lossCooldownMs,
            },
          );
          return false;
        }
        if (
          spot &&
          mc.rsiExhaustionGateEnabled &&
          mc.rsiExhaustionMaxEntry > 0
        ) {
          const yesRsiCap = yesRsiExhaustionMaxForTicker(
            ticker,
            mc.rsiExhaustionMaxEntry,
            mc.rsiExhaustionMaxEntry15mYes,
          );
          if (side === "yes" && spot.rsi > yesRsiCap) {
            skipped.rsiExhaustion++;
            logBuyDeferral(
              ticker,
              BuyDeferralCode.OpeningRsiExhaustionYes,
              `${reason}: RSI exhaustion (YES side)`,
              {
                rsi: spot.rsi.toFixed(2),
                rsiExhaustionMaxEntry: yesRsiCap,
                side,
              },
            );
            return false;
          }
          if (side === "no" && spot.rsi < 100 - mc.rsiExhaustionMaxEntry) {
            skipped.rsiExhaustion++;
            logBuyDeferral(
              ticker,
              BuyDeferralCode.OpeningRsiExhaustionNo,
              `${reason}: RSI exhaustion (NO side)`,
              {
                rsi: spot.rsi.toFixed(2),
                rsiExhaustionMinForNo: 100 - mc.rsiExhaustionMaxEntry,
                side,
              },
            );
            return false;
          }
        }
        if (
          spot &&
          mc.volumeMinTrendForEntry > 0 &&
          spot.volumeTrend < mc.volumeMinTrendForEntry
        ) {
          skipped.volumeDecline++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.OpeningVolumeTrendBelowMinimum,
            `${reason}: volume trend below minimum`,
            {
              volumeTrend: spot.volumeTrend.toFixed(4),
              volumeMinTrendForEntry: mc.volumeMinTrendForEntry,
              side,
            },
          );
          return false;
        }
        const buyPriceSnipe = side === "yes" ? impliedYesAsk : impliedNoAsk;
        const strength = dominance / Math.max(impliedYesAsk, impliedNoAsk);
        const { edgePct } = computeEvEdge(
          side,
          impliedYesAsk,
          impliedNoAsk,
          yesDepth,
          noDepth,
          strength,
          mc,
          spotInputs,
        );
        let minEdgeSnipe = isTopUp
          ? mc.minEdgePct * mc.topUpEdgeMultiplier
          : mc.minEdgePct;
        if (
          mc.cheapEntryMaxImpliedAsk > 0 &&
          buyPriceSnipe < mc.cheapEntryMaxImpliedAsk
        ) {
          minEdgeSnipe *= mc.cheapEntryMinEdgeMultiplier;
        }
        if (edgePct < minEdgeSnipe) {
          logBuyDeferral(
            ticker,
            BuyDeferralCode.OpeningEdgeTooLow,
            `${reason}: edge too low`,
            {
              edgePct: edgePct.toFixed(2),
              minEdge: minEdgeSnipe.toFixed(2),
              side,
            },
          );
          return false;
        }
        const nowMsSnipe = Date.now();
        if (
          shouldDeferHighEdgeEarlyCycle(mc, {
            edgePct,
            spreadVal,
            historyLen: history.length,
            openingSnipePath: fromOpeningSnipe,
            market,
            nowMs: nowMsSnipe,
          })
        ) {
          skipped.highEdgeEarlyDefer++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.OpeningHighEdgeEarlyDefer,
            `${reason}: high-edge early-market defer`,
            {
              edgePct: edgePct.toFixed(2),
              spread: spreadVal.toFixed(4),
              historyLen: history.length,
              openingSnipePath: fromOpeningSnipe,
            },
          );
          return false;
        }
        const atrFactor = spot ? spot.atr / spot.spotPrice : undefined;
        const posSize = resolvePositionSize(
          mc,
          edgePct,
          strength,
          spreadVal,
          mc.minPositionSize,
          riskCfg.maxPositionSize,
          atrFactor,
        );
        const sig = buildDirectionalSignal(
          market,
          orderbook,
          mc,
          side,
          edgePct,
          reason,
          strength,
          posSize,
          isTopUp,
          {
            trendDisplacement: trendStats.displacement,
            trendVolatility: trendStats.volatility,
            spotVsStrikePct,
            trendUpStrength: side === "yes" ? strength : 0,
            trendDownStrength: side === "no" ? strength : 0,
            ...(spot ? spotEntryFeaturesFromSnapshot(spot, side) : {}),
          },
        );
        if (sig) {
          signals.push(sig);
          return true;
        }
        logBuyDeferral(
          ticker,
          BuyDeferralCode.OpeningBuildDirectionalSignalFailed,
          `${reason}: buildDirectionalSignal failed`,
          {
            side,
          },
        );
        return false;
      };

      if (mc.openingSnipeEnabled && history.length === 1) {
        if (tryFavorite("opening favorite", true)) continue;
      }

      evaluated++;

      const trend = impliedYesTrendStrength(
        history,
        mc.minSnapshots,
        mc.minPriceMove,
      );
      if (!trend) {
        skipped.noTrend++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.InsufficientTrendHistory,
          "insufficient trend history",
          {
            historyLen: history.length,
            minSnapshots: mc.minSnapshots,
          },
        );
        continue;
      }

      if (
        mc.minDisplacement > 0 &&
        Math.abs(trend.displacement) < mc.minDisplacement
      ) {
        skipped.lowDisp++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.DisplacementTooLow,
          "displacement too low",
          {
            displacement: trend.displacement.toFixed(4),
            minDisplacement: mc.minDisplacement,
          },
        );
        continue;
      }

      const minTrend = isTopUp
        ? mc.minTrendStrength * mc.topUpTrendMultiplier
        : mc.minTrendStrength;
      const strikeDistMain = resolveMinStrikeDistancePct(mc);
      const strikeThresholdMainEff = strictHoursActive
        ? Math.max(
            strikeDistMain.threshold,
            signalCfg.entryHoursStrictMinStrikeDistancePct,
          )
        : strikeDistMain.threshold;

      if (mc.dualLegEdgeSelectionEnabled) {
        if (impliedYesAsk <= 0 || impliedNoAsk <= 0) {
          skipped.invalidImplied++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.InvalidImpliedAskNonPositive,
            "invalid implied ask (non-positive)",
            {
              impliedYesAsk,
              impliedNoAsk,
            },
          );
          continue;
        }

        if (
          spot &&
          mc.volumeMinTrendForEntry > 0 &&
          spot.volumeTrend < mc.volumeMinTrendForEntry
        ) {
          skipped.volumeDecline++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.VolumeTrendBelowMinimum,
            "volume trend below minimum",
            {
              volumeTrend: spot.volumeTrend.toFixed(4),
              volumeMinTrendForEntry: mc.volumeMinTrendForEntry,
            },
          );
          continue;
        }

        const legScoreArgs = {
          trend,
          minTrend,
          mc,
          orderbook,
          impliedYesAsk,
          impliedNoAsk,
          yesDepth,
          noDepth,
          spreadVal,
          spot,
          strikePrice,
          strikeThresholdEff: strikeThresholdMainEff,
          spotInputs,
          recentTrades,
          ticker,
          isTopUp,
          market,
          historyLen: history.length,
          nowMs: Date.now(),
        };
        const yesScore = scoreLegCandidate({ side: "yes", ...legScoreArgs });
        const noScore = scoreLegCandidate({ side: "no", ...legScoreArgs });
        const winner = pickBestLeg(yesScore, noScore);

        if (!winner) {
          skipped.dualLegNoEligible++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.DualLegNoEligibleSide,
            "dual-leg: no eligible side",
            {
              edgeYes: yesScore.edgePct.toFixed(2),
              edgeNo: noScore.edgePct.toFixed(2),
              eligibleYes: yesScore.eligible,
              eligibleNo: noScore.eligible,
              rejectYes: yesScore.rejectReason,
              rejectNo: noScore.rejectReason,
              buildBlockYes: yesScore.buildBlock,
              buildBlockNo: noScore.buildBlock,
              ...dualLegRejectExtraFields(yesScore, noScore, minTrend),
            },
          );
          continue;
        }

        log.info("Dual-leg edge pick", {
          legPickMode: "dual_edge",
          ticker,
          side: winner.side,
          edgeYes: yesScore.edgePct.toFixed(2),
          edgeNo: noScore.edgePct.toFixed(2),
          edgePct: winner.edgePct.toFixed(2),
        });

        const side = winner.side;
        const edgePct = winner.edgePct;
        const strength = winner.strength;
        const atrFactor = spot ? spot.atr / spot.spotPrice : undefined;
        const posSize = resolvePositionSize(
          mc,
          edgePct,
          strength,
          spreadVal,
          mc.minPositionSize,
          riskCfg.maxPositionSize,
          atrFactor,
        );
        const spotTag = spotInputs
          ? ` spot=${spotInputs.spot.spotPrice.toFixed(0)} strike=${spotInputs.strikePrice.toFixed(0)}`
          : "";
        const trendLabel =
          side === "yes"
            ? `dual-edge YES edge=${edgePct.toFixed(2)} trend up=${trend.upStrength.toFixed(2)} disp=${trend.displacement.toFixed(3)}${spotTag}`
            : `dual-edge NO edge=${edgePct.toFixed(2)} trend dn=${trend.downStrength.toFixed(2)} disp=${trend.displacement.toFixed(3)}${spotTag}`;
        const sig = buildDirectionalSignal(
          market,
          orderbook,
          mc,
          side,
          edgePct,
          trendLabel,
          strength,
          posSize,
          isTopUp,
          {
            trendDisplacement: trend.displacement,
            trendVolatility: trendStats.volatility,
            spotVsStrikePct,
            trendUpStrength: trend.upStrength,
            trendDownStrength: trend.downStrength,
            ...(spot ? spotEntryFeaturesFromSnapshot(spot, side) : {}),
          },
        );
        if (sig) {
          signals.push(sig);
        } else {
          skipped.buildFail++;
          const buildBlock = directionalSignalBlockReason(orderbook, mc, side);
          logBuyDeferral(
            ticker,
            BuyDeferralCode.BuildDirectionalSignalFailed,
            "buildDirectionalSignal failed",
            {
              side,
              edgePct: edgePct.toFixed(2),
              trendLabel,
              buildBlock,
            },
          );
        }
        continue;
      }

      let side: "yes" | "no" | null = null;
      const upOk = trend.upStrength >= minTrend;
      const dnOk = trend.downStrength >= minTrend;
      if (upOk && dnOk) {
        /* Both legs qualify: pick the stronger step-count direction (old code always chose YES). */
        side = trend.upStrength >= trend.downStrength ? "yes" : "no";
      } else if (upOk) {
        side = "yes";
      } else if (dnOk) {
        side = "no";
      }
      if (!side) {
        skipped.noDirection++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.TrendStrengthBelowThreshold,
          "trend strength below threshold",
          {
            upStrength: trend.upStrength.toFixed(3),
            downStrength: trend.downStrength.toFixed(3),
            minTrend,
          },
        );
        continue;
      }

      if (
        (side === "yes" && trend.displacement < 0) ||
        (side === "no" && trend.displacement > 0)
      ) {
        skipped.dirDispMismatch++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.DirectionVsDisplacementMismatch,
          "direction vs displacement mismatch",
          {
            side,
            displacement: trend.displacement.toFixed(4),
            upStrength: trend.upStrength.toFixed(4),
            downStrength: trend.downStrength.toFixed(4),
            minTrend,
            note: "Step-count trend picked this side, but net implied-YES move over the window disagrees (displacement = last − first impliedYesAsk).",
          },
        );
        continue;
      }

      if (spot && strikePrice && strikeThresholdMainEff > 0) {
        const distPct = ((spot.spotPrice - strikePrice) / strikePrice) * 100;
        const required =
          side === "yes" ? strikeThresholdMainEff : -strikeThresholdMainEff;
        if (side === "yes" ? distPct < required : distPct > required) {
          skipped.strikeDistance++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.MinStrikeDistanceNotMet,
            "min strike distance not met",
            {
              side,
              distPct: distPct.toFixed(4),
              required,
              minStrikeDistancePct: mc.minStrikeDistancePct,
              strictEntryHoursModeEnabled:
                signalCfg.entryHoursStrictModeEnabled,
              strictEntryHoursApplied: strictHoursActive,
              strictEntryHoursMinStrikeDistancePct:
                signalCfg.entryHoursStrictMinStrikeDistancePct,
              strictHourEt: hourEt ?? undefined,
            },
          );
          continue;
        }
      }

      if (
        topUpBlockedBySpotVsStrike(
          isTopUp,
          side,
          spot,
          strikePrice,
          mc.topUpMinSpotVsStrikePct,
        )
      ) {
        skipped.topUpVsStrike++;
        const distPctMain =
          spot && strikePrice != null && strikePrice > 0
            ? ((spot.spotPrice - strikePrice) / strikePrice) * 100
            : null;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.TopUpSpotVsStrikeGate,
          "top-up spot vs strike gate",
          {
            side,
            isTopUp,
            distPct: distPctMain !== null ? distPctMain.toFixed(4) : undefined,
            minSpotVsStrikePct: mc.topUpMinSpotVsStrikePct,
          },
        );
        continue;
      }

      if (
        lossCooldownBlocksSide(recentTrades, ticker, side, mc.lossCooldownMs)
      ) {
        skipped.cooldown++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.LossCooldownAfterPriorLoss,
          "loss cooldown after prior loss",
          {
            side,
            lossCooldownMs: mc.lossCooldownMs,
          },
        );
        continue;
      }

      if (mc.spotConfirmationRequired && spot) {
        const spotDir =
          spot.spotMomentumPct > 0
            ? "yes"
            : spot.spotMomentumPct < 0
              ? "no"
              : null;
        if (spotDir !== null && spotDir !== side) {
          skipped.spotConfirm++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.SpotMomentumConfirmationFailed,
            "spot momentum confirmation failed",
            {
              kalshiSide: side,
              spotSide: spotDir,
              spotMomentumPct: spot.spotMomentumPct.toFixed(4),
            },
          );
          continue;
        }
      }

      if (spot && mc.rsiExhaustionGateEnabled && mc.rsiExhaustionMaxEntry > 0) {
        const yesRsiCap = yesRsiExhaustionMaxForTicker(
          ticker,
          mc.rsiExhaustionMaxEntry,
          mc.rsiExhaustionMaxEntry15mYes,
        );
        if (side === "yes" && spot.rsi > yesRsiCap) {
          skipped.rsiExhaustion++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.RsiExhaustionYes,
            "RSI exhaustion (YES side)",
            {
              rsi: spot.rsi.toFixed(2),
              rsiExhaustionMaxEntry: yesRsiCap,
              side,
            },
          );
          continue;
        }
        if (side === "no" && spot.rsi < 100 - mc.rsiExhaustionMaxEntry) {
          skipped.rsiExhaustion++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.RsiExhaustionNo,
            "RSI exhaustion (NO side)",
            {
              rsi: spot.rsi.toFixed(2),
              rsiExhaustionMinForNo: 100 - mc.rsiExhaustionMaxEntry,
              side,
            },
          );
          continue;
        }
      }

      if (
        spot &&
        mc.volumeMinTrendForEntry > 0 &&
        spot.volumeTrend < mc.volumeMinTrendForEntry
      ) {
        skipped.volumeDecline++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.VolumeTrendBelowMinimum,
          "volume trend below minimum",
          {
            volumeTrend: spot.volumeTrend.toFixed(4),
            volumeMinTrendForEntry: mc.volumeMinTrendForEntry,
            side,
          },
        );
        continue;
      }

      if (spot && mc.emaCrossConfirmEnabled) {
        if (
          (side === "yes" && !spot.emaCrossUp) ||
          (side === "no" && spot.emaCrossUp)
        ) {
          skipped.emaCrossFail++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.EmaCrossConfirmationFailed,
            "EMA cross confirmation failed",
            {
              side,
              emaCrossUp: spot.emaCrossUp,
            },
          );
          continue;
        }
      }

      if (impliedYesAsk <= 0 || impliedNoAsk <= 0) {
        skipped.invalidImplied++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.InvalidImpliedAskNonPositive,
          "invalid implied ask (non-positive)",
          {
            impliedYesAsk,
            impliedNoAsk,
          },
        );
        continue;
      }

      const buyPrice = side === "yes" ? impliedYesAsk : impliedNoAsk;
      const strength = side === "yes" ? trend.upStrength : trend.downStrength;
      if (
        mc.cheapEntryMaxImpliedAsk > 0 &&
        buyPrice < mc.cheapEntryMaxImpliedAsk &&
        mc.cheapEntryMinTrendStrengthMultiplier > 1
      ) {
        const minTrend = isTopUp
          ? mc.minTrendStrength * mc.topUpTrendMultiplier
          : mc.minTrendStrength;
        if (strength < minTrend * mc.cheapEntryMinTrendStrengthMultiplier) {
          skipped.cheapEntryWeakTrend++;
          logBuyDeferral(
            ticker,
            BuyDeferralCode.CheapEntryTrendStrengthTooWeak,
            "cheap entry: trend strength too weak vs multiplier",
            {
              side,
              strength: strength.toFixed(4),
              minTrendRequired: (
                minTrend * mc.cheapEntryMinTrendStrengthMultiplier
              ).toFixed(4),
              minTrend,
              cheapEntryMinTrendStrengthMultiplier:
                mc.cheapEntryMinTrendStrengthMultiplier,
              buyPrice: buyPrice.toFixed(4),
              cheapEntryMaxImpliedAsk: mc.cheapEntryMaxImpliedAsk,
            },
          );
          continue;
        }
      }

      const { edgePct } = computeEvEdge(
        side,
        impliedYesAsk,
        impliedNoAsk,
        yesDepth,
        noDepth,
        strength,
        mc,
        spotInputs,
      );
      let minEdge = isTopUp
        ? mc.minEdgePct * mc.topUpEdgeMultiplier
        : mc.minEdgePct;
      if (
        mc.cheapEntryMaxImpliedAsk > 0 &&
        buyPrice < mc.cheapEntryMaxImpliedAsk
      ) {
        minEdge *= mc.cheapEntryMinEdgeMultiplier;
      }
      if (edgePct < minEdge) {
        skipped.lowEdge++;
        logBuyDeferral(ticker, BuyDeferralCode.EdgeTooLow, "edge too low", {
          edgePct: edgePct.toFixed(2),
          minEdge: minEdge.toFixed(2),
          side,
          spread: spreadVal.toFixed(3),
          displacement: trend.displacement.toFixed(3),
          strength: strength.toFixed(2),
          hasSpot: !!spotInputs,
          isTopUp,
        });
        continue;
      }

      const nowMsMain = Date.now();
      if (
        shouldDeferHighEdgeEarlyCycle(mc, {
          edgePct,
          spreadVal,
          historyLen: history.length,
          openingSnipePath: false,
          market,
          nowMs: nowMsMain,
        })
      ) {
        skipped.highEdgeEarlyDefer++;
        logBuyDeferral(
          ticker,
          BuyDeferralCode.HighEdgeEarlyMarketDefer,
          "high-edge early-market defer",
          {
            edgePct: edgePct.toFixed(2),
            spread: spreadVal.toFixed(4),
            historyLen: history.length,
            minEdgePct: mc.highEdgeDeferMinEdgePct,
            maxMarketAgeMinutes: mc.highEdgeDeferMaxMarketAgeMinutes,
          },
        );
        continue;
      }

      const atrFactor = spot ? spot.atr / spot.spotPrice : undefined;
      const posSize = resolvePositionSize(
        mc,
        edgePct,
        strength,
        spreadVal,
        mc.minPositionSize,
        riskCfg.maxPositionSize,
        atrFactor,
      );

      const spotTag = spotInputs
        ? ` spot=${spotInputs.spot.spotPrice.toFixed(0)} strike=${spotInputs.strikePrice.toFixed(0)}`
        : "";
      const trendLabel =
        side === "yes"
          ? `trend up=${trend.upStrength.toFixed(2)} disp=${trend.displacement.toFixed(3)}${spotTag}`
          : `trend dn=${trend.downStrength.toFixed(2)} disp=${trend.displacement.toFixed(3)}${spotTag}`;
      const sig = buildDirectionalSignal(
        market,
        orderbook,
        mc,
        side,
        edgePct,
        trendLabel,
        strength,
        posSize,
        isTopUp,
        {
          trendDisplacement: trend.displacement,
          trendVolatility: trendStats.volatility,
          spotVsStrikePct,
          trendUpStrength: trend.upStrength,
          trendDownStrength: trend.downStrength,
          ...(spot ? spotEntryFeaturesFromSnapshot(spot, side) : {}),
        },
      );
      if (sig) {
        signals.push(sig);
      } else {
        skipped.buildFail++;
        const buildBlock = directionalSignalBlockReason(orderbook, mc, side);
        logBuyDeferral(
          ticker,
          BuyDeferralCode.BuildDirectionalSignalFailed,
          "buildDirectionalSignal failed",
          {
            side,
            edgePct: edgePct.toFixed(2),
            trendLabel,
            buildBlock,
          },
        );
      }
    }

    if (candidates.length > 0) {
      log.info(
        `Evaluated ${evaluated}/${candidates.length} candidates → ${signals.length} signals`,
        skipped,
      );
    }

    return signals;
  },
};

export type TradeSide = "yes" | "no" | "both";

export interface Signal {
  ticker: string;
  title: string;
  bestYesBidPrice: number;
  bestNoBidPrice: number;
  impliedYesAsk: number;
  impliedNoAsk: number;
  takerFeeYes: number;
  takerFeeNo: number;
  totalCostPerContract: number;
  edgePct: number;
  yesDepth: number;
  noDepth: number;
  volume: number;
  detectedAt: string;
  marketCloseAt?: string;
  strategy?: string;
  side?: TradeSide;
  entryReason?: string;
  suggestedPositionSize?: number;
  isTopUp?: boolean;
  /** Strength (0–1) used for `trend_spread` position sizing (chosen-leg trend score). */
  sizingStrength?: number;
  /** YES-leg trend strength (0–1) at signal time when the directional strategy computed both legs. */
  entryTrendUpStrength?: number;
  /** NO-leg trend strength (0–1) at signal time when the directional strategy computed both legs. */
  entryTrendDownStrength?: number;
  /** Combined YES+NO implied spread at signal time (`impliedYesAsk + impliedNoAsk - 1`). */
  combinedSpreadAtEntry?: number;
  /** Chosen-side spread at entry (`impliedAsk - bestBid` on trade leg). */
  directionalSpreadAtEntry?: number;
  /** Net implied-YES displacement over recent snapshots near entry. */
  entryTrendDisplacement?: number;
  /** Short-window implied-YES volatility near entry (stddev). */
  entryTrendVolatility?: number;
  /** Raw spot-vs-strike pct: ((spot-strike)/strike)*100 at entry when available. */
  entrySpotVsStrikePct?: number;
  /** Coinbase 14-period RSI (0–100) at entry when spot data was available. */
  entryRsi?: number;
  /** Side-aligned Coinbase spot momentum (% over recent 1m candles) at entry. */
  entrySpotMomentumPct?: number;
  /** Recent vs prior 3-candle volume ratio at entry (>1 = increasing participation). */
  entryVolumeTrend?: number;
  /** ATR / spot × 100 at entry (regime volatility scale). */
  entryAtrPct?: number;
  /** 1 when EMA5/EMA9 micro-trend aligns with chosen side at entry. */
  entryEmaCrossAligned?: number;
  /** AI model-predicted win probability for the contemplated trade. */
  aiPredWinProb?: number;
  /** AI model confidence for predicted class (`max(p, 1-p)`). */
  aiPredConfidence?: number;
  /** AI model class label from configured confidence band. */
  aiPredLabel?: "win" | "loss";
  /** Model version/hash that produced this prediction. */
  aiModelVersion?: string;
  /** Prediction timestamp (ISO). */
  aiPredAt?: string;
  /** True when gate is off but an in-band prediction would have blocked entry. */
  aiShadowWouldBlock?: boolean;
}

export interface TradeRecord {
  id: string;
  ticker: string;
  title: string;
  strategy?: string;
  entryReason?: string;
  yesOrderId: string;
  noOrderId: string;
  yesPrice: number;
  noPrice: number;
  yesContracts: number;
  noContracts: number;
  totalCost: number;
  totalFees: number;
  edgePct: number;
  status: "open" | "settled" | "failed" | "partial" | "pending";
  pnl: number | null;
  settledAt: string | null;
  marketCloseAt: string | null;
  createdAt: string;
  /** True when the trade was placed in paper mode. Missing on legacy trades. */
  paperTrade?: boolean;
  /** True when created from Kalshi portfolio fill import (not the bot executor). */
  external?: boolean;
  /**
   * Paper reset archived this row: hidden from dashboard/blotter and excluded from
   * the trading cycle, but kept in Firestore for GRU training / backtests.
   */
  archived?: boolean;
  /** ISO timestamp when `archived` was set (e.g. `reset_paper`). */
  archivedAt?: string;
  /** ML-only row from `build-synthetic-settled-dataset` (not stored in live `trades` by default). */
  synthetic?: boolean;
  /** AI model-predicted win probability at entry time. */
  aiPredWinProb?: number;
  /** AI model confidence at entry time (`max(p, 1-p)`). */
  aiPredConfidence?: number;
  /** AI model class label at entry time. */
  aiPredLabel?: "win" | "loss";
  /** Model version/hash that produced this prediction. */
  aiModelVersion?: string;
  /** Prediction timestamp (ISO). */
  aiPredAt?: string;
  /** True when AI gate was enabled and a prediction was used to make the entry decision. */
  aiDecisionUsed?: boolean;
  /** True when `aiDecisionMultiplier` was > 1 and the entry was an in-band predicted win. */
  aiDecisionMultiplierApplied?: boolean;
  /** True when `aiLossDecisionMultiplier` was applied on an in-band predicted loss. */
  aiLossDecisionMultiplierApplied?: boolean;
  /** Combined YES+NO implied spread at entry. */
  combinedSpreadAtEntry?: number;
  /** Chosen-side spread at entry (`impliedAsk - bestBid` on trade leg). */
  directionalSpreadAtEntry?: number;
  /** Net implied-YES displacement over recent snapshots near entry. */
  entryTrendDisplacement?: number;
  /** Short-window implied-YES volatility near entry (stddev). */
  entryTrendVolatility?: number;
  /** Raw spot-vs-strike pct: ((spot-strike)/strike)*100 at entry when available. */
  entrySpotVsStrikePct?: number;
  /** Coinbase RSI (0–100) at entry when recorded. */
  entryRsi?: number;
  /** Side-aligned Coinbase spot momentum % at entry when recorded. */
  entrySpotMomentumPct?: number;
  /** Recent vs prior 3-candle volume ratio at entry. */
  entryVolumeTrend?: number;
  /** ATR / spot × 100 at entry. */
  entryAtrPct?: number;
  /** 1 when EMA micro-trend aligned with chosen side at entry. */
  entryEmaCrossAligned?: number;
  /** True when gate is off but an in-band prediction would have blocked entry. */
  aiShadowWouldBlock?: boolean;
  /** YES resting depth observed at entry signal time. */
  yesDepthAtEntry?: number;
  /** NO resting depth observed at entry signal time. */
  noDepthAtEntry?: number;
  /** Market volume observed at entry signal time. */
  volumeAtEntry?: number;
  /** Chosen-leg trend strength (0–1) at entry; mirrors `Signal.sizingStrength`. */
  sizingStrength?: number;
  /** YES-leg trend strength (0–1) at entry when recorded by the strategy. */
  entryTrendUpStrength?: number;
  /** NO-leg trend strength (0–1) at entry when recorded by the strategy. */
  entryTrendDownStrength?: number;
}

export interface OpenPosition {
  ticker: string;
  title: string;
  yesOrderId: string;
  noOrderId: string;
  yesClientOrderId: string;
  noClientOrderId: string;
  yesPrice: number;
  noPrice: number;
  yesContracts: number;
  noContracts: number;
  totalCost: number;
  openedAt: string;
  /** `state.scanCount` at initial entry; used for top-up min-cycle gate. */
  openedAtScanCount?: number;
  topUpCount?: number;
  lastEntryAt?: string;
}

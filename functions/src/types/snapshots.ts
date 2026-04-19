export interface PriceSnapshot {
  bestYesBid: number;
  bestNoBid: number;
  impliedYesAsk: number;
  impliedNoAsk: number;
  timestamp: number;
}

export interface SpotSnapshot {
  spotPrice: number;
  atr: number;
  spotMomentumPct: number;
  /** 14-period RSI on 1m candles (0–100). 50 = neutral default when insufficient data. */
  rsi: number;
  /** 5-period EMA of 1m close prices. */
  ema5: number;
  /** 9-period EMA of 1m close prices. */
  ema9: number;
  /** True when ema5 > ema9 (bullish micro-trend on the underlying). */
  emaCrossUp: boolean;
  /** Volume-weighted average price across the candle window. */
  vwap: number;
  /** Ratio of recent 3-candle volume to prior 3-candle volume (>1 = increasing). */
  volumeTrend: number;
  /** Volume-weighted momentum: like spotMomentumPct but high-volume candles count more. */
  volumeWeightedMomentumPct: number;
  fetchedAt: number;
}

/** Matched Polymarket market vs this Kalshi ticker (Gamma + optional CLOB mid). */
export interface PolymarketSnapshot {
  impliedYesMid: number;
  kalshiYesMid: number;
  /** Kalshi YES mid minus Polymarket YES (positive = Kalshi more bullish on YES). */
  spreadKalshiMinusPoly: number;
  matchedQuestion: string;
  matchedSlug?: string;
  conditionId?: string;
  closeDeltaMs: number;
  sourceBook: boolean;
  fetchedAt: number;
}

export type BotState = "running" | "paused" | "error";

export interface StrategyInfo {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

export interface RuntimeConfig {
  scanIntervalMs: number;
  minEdgePct: number;
  minVolume: number;
  minCloseHours: number;
  shortTermOnly: boolean;
  shortTermMaxCloseHours: number;
  shortTermMinCloseMinutes: number;
  coinFlipMaxMidDeviation: number;
  minMinutesBeforeClose: number;
  maxMinutesToClose: number;
  minLegImpliedAsk: number;
  /** Directional entry band + cheap-entry tuning (effective global values). */
  minEntryImpliedAsk?: number;
  maxEntryImpliedAsk?: number;
  cheapEntryMaxImpliedAsk?: number;
  cheapEntryMinEdgeMultiplier?: number;
  cheapEntryMinTrendStrengthMultiplier?: number;
  maxPositionSize: number;
  maxOpenPositions: number;
  dailyLossLimit: number;
  totalCapitalLimit: number;
  /** Rolling loss-streak auto-pause (global). */
  lossStreakPauseEnabled?: boolean;
  lossStreakMinLosses?: number;
  lossStreakWindowMinutes?: number;
  lossStreakMaxLossAmount?: number;
  minMinutesAfterOpen: number;
  paperTrade: boolean;
  /** ET clock hours (0-23) where new entries are disabled. */
  disabledEntryHoursEt?: number[];
  entryHoursStrictModeEnabled?: boolean;
  entryHoursStrictMinStrikeDistancePct?: number;
  minStrikeDistancePct: number;
  /** When true, effective min strike distance scales with Coinbase ATR% (see momentum config). */
  autoStrikeDistance?: boolean;
  autoStrikeDistanceAtrMultiple?: number;
  positionSizingMode?: "edge" | "trend_spread";
  positionSizingTrendWeight?: number;
  positionSizingSpreadRef?: number;
  maxSpread: number;
  /** 0 = use combined spread only; > 0 = gate on chosen leg (ask − bid). */
  maxDirectionalSpread?: number;
  minDisplacement: number;
  /** Minimum up/down strength (0–1) from implied YES trend to allow entry. */
  minTrendStrength?: number;
  topUpEnabled: boolean;
  topUpMinSpotVsStrikePct: number;
  topUpCooldownSec: number;
  topUpMinCyclesSinceOpen: number;
  topUpMinMinutesSinceFirstOpen: number;
  topUpMaxCount: number;
  topUpEdgeMultiplier: number;
  topUpTrendMultiplier: number;
  topUpMaxMinutesToClose: number;
  earlyTakeProfitEnabled: boolean;
  earlyTakeProfitPrice: number;
  earlyTakeProfitMinMinutesLeft: number;
  earlyTakeProfitMaxSpotDistancePct: number;
  earlyCutLossEnabled: boolean;
  earlyCutLossPrice: number;
  earlyCutLossMinMinutesLeft: number;
  exitMonitorEnabled: boolean;
  stopLossPct: number;
  stopLossSpotProximityPct: number;
  cryptoEventPrefixes?: string[];
  /** Defer one cycle on very high edge early in market life (see momentum high-edge defer). */
  highEdgeDeferEnabled?: boolean;
  /** Min model edge (%) to qualify for deferral; 0 disables the edge gate. */
  highEdgeDeferMinEdgePct?: number;
  /** Only defer when minutes since open is strictly below this. */
  highEdgeDeferMaxMarketAgeMinutes?: number;
  /** Combined YES+NO spread threshold (“wide book”). */
  highEdgeDeferMinSpread?: number;
  /** Thin history if snapshots ≤ minSnapshots + this. */
  highEdgeDeferThinHistoryExtraSnapshots?: number;
  /** Market-specific dashboard overrides keyed by market prefix. */
  perMarketOverrides?: Record<string, Partial<RuntimeConfig>>;
}

export interface BotStatus {
  state: BotState;
  uptime: number;
  scanCount: number;
  lastScanAt: string | null;
  startedAt: string;
  paperMode: boolean;
  paperBalance: number | null;
  strategies: StrategyInfo[];
  runtimeConfig: RuntimeConfig;
}

export interface OrderbookLevel {
  price: number;
  count: number;
}

export interface ParsedOrderbook {
  yesBids: OrderbookLevel[];
  noBids: OrderbookLevel[];
  bestYesBid: OrderbookLevel | null;
  bestNoBid: OrderbookLevel | null;
}

export interface ScannedMarket {
  ticker: string;
  title: string;
  volume: number;
  closeTs: number;
  bestYesBid: number;
  bestNoBid: number;
  impliedYesAsk: number;
  impliedNoAsk: number;
  rawCost: number;
  edgePct: number;
  hasSignal: boolean;
}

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
  /** Strength (0–1) used for `trend_spread` position sizing; also logged on activity entries for analyze:trades. */
  sizingStrength?: number;
  /** Combined YES+NO implied spread at signal time (`impliedYesAsk + impliedNoAsk - 1`). */
  combinedSpreadAtEntry?: number;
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
  status: "open" | "settled" | "failed" | "partial";
  pnl: number | null;
  settledAt: string | null;
  marketCloseAt: string | null;
  createdAt: string;
  /** True when the trade was placed in paper mode. Missing on legacy trades. */
  paperTrade?: boolean;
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

export interface PersistedState {
  paused: boolean;
  dailyNetRealizedPnl: number;
  lastResetDate: string;
  paperBalance: number | null;
  enabledStrategies?: string[];
  scanCount: number;
  lastScanAt: string | null;
  startedAt: string;
  paperTradeOverride?: boolean;
  /**
   * Manual resume guard for loss-streak auto-pause.
   * When set, only losses settled strictly after this time are eligible
   * to trigger a new loss-streak auto-pause.
   */
  lossStreakResumeAfterMs?: number;
}

export interface RiskStatus {
  dailyNetRealizedPnl: number;
  dailyLossUsed: number;
  dailyLossLimit: number;
  openPositions: number;
  maxOpenPositions: number;
  capitalDeployed: number;
  totalCapitalLimit: number;
  paperBalance: number | null;
  kalshiBalance: number | null;
}

export interface Alert {
  id: string;
  severity: "info" | "warning" | "error" | "success" | "critical";
  message: string;
  timestamp: string;
}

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

/**
 * One row when the momentum strategy skips a buy on a candidate (Firestore `buyDeferrals`).
 * Populated each cycle for review / dashboards.
 */
export interface BuyDeferralRecord {
  ticker: string;
  /** Short machine-friendly reason (matches log message after ticker). */
  reason: string;
  /** Optional structured fields (spread, thresholds, etc.). */
  fields?: Record<string, unknown>;
}

/** Analytics / audit trail for profitability research (Firestore `activityLogs`). */
export type ActivityLogKind =
  | "entry"
  | "exit"
  | "hedge"
  | "settlement"
  | "arb_entry"
  | "arb_failed";

export interface ActivityLogEntry {
  id: string;
  createdAt: string;
  paperTrade: boolean;
  kind: ActivityLogKind;
  ticker: string;
  title?: string;
  /** Firestore `trades` document id when applicable */
  tradeId?: string;
  strategy?: string;
  /**
   * Human-readable primary reason: strategy `entryReason`, `exit:take_profit`, etc.
   */
  reason: string;
  side?: TradeSide;
  yesContracts?: number;
  noContracts?: number;
  yesPrice?: number;
  noPrice?: number;
  /** Single-leg shorthand (directional / hedge leg) */
  contracts?: number;
  price?: number;
  totalCost?: number;
  totalFees?: number;
  edgePct?: number;
  pnl?: number | null;
  marketCloseAt?: string | null;
  /** Extra structured fields for analysis (risk snapshot, book, exit metrics, …) */
  context?: Record<string, unknown>;
}

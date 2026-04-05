export type BotState = "running" | "paused" | "error";

export interface StrategyInfo {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

export interface RuntimeConfig {
  scanIntervalMs: number;
  settlementCheckIntervalMs: number;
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
  maxPositionSize: number;
  maxOpenPositions: number;
  dailyLossLimit: number;
  totalCapitalLimit: number;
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
}

export interface Alert {
  id: string;
  severity: "info" | "warning" | "error" | "success";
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
  fetchedAt: number;
}

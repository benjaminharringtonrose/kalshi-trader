import type {
  Signal,
  OpenPosition,
  PriceSnapshot,
  TradeRecord,
  SpotSnapshot,
  PolymarketSnapshot,
  BuyDeferralRecord,
} from "../types";
import type { MarketCandidate } from "../scanner";
import type { RiskOverridesByMarket } from "../firestore-persistence";

export type TradeMode = "arb" | "directional";
export type TradeSide = "yes" | "no" | "both";

export interface StrategySignal extends Signal {
  strategy: string;
  tradeMode: TradeMode;
  side: TradeSide;
  entryReason: string;
  suggestedPositionSize?: number;
}

export interface StrategyContext {
  candidates: MarketCandidate[];
  openPositions: OpenPosition[];
  priceHistoryMap: Map<string, PriceSnapshot[]>;
  recentTrades: TradeRecord[];
  spotDataMap: Map<string, SpotSnapshot>;
  polymarketMap: Map<string, PolymarketSnapshot>;
  marketOverridesByPrefix: RiskOverridesByMarket;
  /** Persisted scan count at start of this cycle (before end-of-cycle increment). */
  scanCount: number;
  /** Accumulates buy deferrals this cycle for Firestore (`buyDeferrals`). */
  buyDeferrals: BuyDeferralRecord[];
}

export interface Strategy {
  id: string;
  name: string;
  description: string;
  evaluate(ctx: StrategyContext): StrategySignal[];
}

const TAKER_FEE_RATE = 0.07;

export function takerFeePerContract(priceDollars: number): number {
  return (
    Math.ceil(TAKER_FEE_RATE * priceDollars * (1 - priceDollars) * 100) / 100
  );
}

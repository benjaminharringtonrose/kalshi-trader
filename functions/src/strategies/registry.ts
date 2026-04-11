import type { MarketCandidate } from "../scanner";
import type {
  OpenPosition,
  PriceSnapshot,
  TradeRecord,
  SpotSnapshot,
  PolymarketSnapshot,
  BuyDeferralRecord,
} from "../types";
import type { Strategy, StrategySignal, StrategyContext } from "./types";
import { custom } from "./ev-directional";
import { createLogger } from "../logger";
import type { RiskOverridesByMarket } from "../firestore-persistence";

const log = createLogger("strategy-registry");

export interface StrategyInfo {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

const ALL_STRATEGIES: Strategy[] = [custom];
const DEFAULT_ENABLED = ["custom"];
const VALID_IDS = new Set(ALL_STRATEGIES.map((s) => s.id));

export class StrategyRegistry {
  private strategies: Strategy[];
  private enabledSet: Set<string>;

  constructor(enabledIds?: string[]) {
    this.strategies = ALL_STRATEGIES;
    const fromState = (enabledIds ?? DEFAULT_ENABLED).filter((id) =>
      VALID_IDS.has(id),
    );
    this.enabledSet = new Set(
      fromState.length > 0 ? fromState : DEFAULT_ENABLED,
    );
    log.info("Strategy registry initialized", {
      enabled: [...this.enabledSet],
    });
  }

  evaluate(
    candidates: MarketCandidate[],
    openPositions: OpenPosition[],
    priceHistoryMap: Map<string, PriceSnapshot[]>,
    recentTrades: TradeRecord[],
    spotDataMap?: Map<string, SpotSnapshot>,
    polymarketMap?: Map<string, PolymarketSnapshot>,
    marketOverridesByPrefix?: RiskOverridesByMarket,
    scanCount = 0,
    buyDeferrals: BuyDeferralRecord[] = [],
  ): StrategySignal[] {
    const seenTickers = new Set<string>();
    const allSignals: StrategySignal[] = [];

    const ctx: StrategyContext = {
      candidates,
      openPositions,
      priceHistoryMap,
      recentTrades,
      spotDataMap: spotDataMap ?? new Map(),
      polymarketMap: polymarketMap ?? new Map(),
      marketOverridesByPrefix: marketOverridesByPrefix ?? {},
      scanCount,
      buyDeferrals,
    };

    for (const strategy of this.strategies) {
      if (!this.enabledSet.has(strategy.id)) continue;
      const signals = strategy.evaluate(ctx);
      for (const signal of signals) {
        if (seenTickers.has(signal.ticker)) continue;
        seenTickers.add(signal.ticker);
        allSignals.push(signal);
      }
    }

    return allSignals;
  }

  toggle(id: string): boolean {
    if (!VALID_IDS.has(id)) return false;
    if (this.enabledSet.has(id)) {
      this.enabledSet.delete(id);
      log.info(`Strategy disabled: ${id}`);
    } else {
      this.enabledSet.add(id);
      log.info(`Strategy enabled: ${id}`);
    }
    return true;
  }

  getEnabledIds(): string[] {
    return [...this.enabledSet];
  }

  getStrategies(): StrategyInfo[] {
    return this.strategies.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      enabled: this.enabledSet.has(s.id),
    }));
  }
}

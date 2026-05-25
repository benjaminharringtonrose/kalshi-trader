/**
 * `CycleContext` is the shared bundle of read-once-per-cycle state that flows
 * through the cycle-mode handlers. It exists so each mode (`full-cycle`,
 * `idle-heavy`, `idle-minimal`) has a single, typed handle to everything it
 * needs — no globals, no module state.
 *
 * Phase 2: this is a passive container. Phase 4 will graft a per-cycle
 * Unit-of-Work onto it (queued trade patches / position writes flushed once).
 */
import type {
  PersistedState,
  TradeRecord,
  PriceSnapshot,
  SpotSnapshot,
  Alert,
} from "../../types";
import type {
  RiskOverrides,
  RiskOverridesByMarket,
} from "../../persistence/firestore-persistence";
import type { RiskManager } from "../policy/risk";
import {
  CyclePersistence,
  createCyclePersistence,
} from "./persistence";

export type CycleContext = {
  readonly state: PersistedState;
  readonly riskManager: RiskManager;
  readonly riskOverrides: RiskOverrides;
  readonly riskOverridesByMarket: RiskOverridesByMarket;
  /**
   * Trades loaded for this cycle. Mode handlers replace this when they pull
   * in additional history (e.g. exits return a fresh list). Treat as
   * cycle-local mutable state; persistence is handled separately.
   */
  trades: TradeRecord[];
  peakRoiByTicker: Map<string, number | null>;
  priceHistoryMap: Map<string, PriceSnapshot[]>;
  spotDataMap?: Map<string, SpotSnapshot>;
  /**
   * Prior bot trades for the AI model (loaded once per cycle). `null` means
   * "not yet loaded"; an empty array means "loaded, none found". Full-cycle
   * populates this before executor evaluation so each signal doesn't pay an
   * extra Firestore round-trip.
   */
  aiPriorTrades: TradeRecord[] | null;
  /** Alerts collected during the cycle; flushed once at the end of dispatch. */
  alerts: Alert[];
  /** Per-cycle Unit-of-Work — batched persistence flushed once at cycle end. */
  readonly persistence: CyclePersistence;
  readonly dryRun: boolean;
  readonly tradesSinceIso: string;
  readonly nowMs: number;
  /** Set when the cycle is running in a restricted entry hour. */
  readonly entryHourEt: number | null;
};

export type CycleContextInit = {
  state: PersistedState;
  riskManager: RiskManager;
  riskOverrides: RiskOverrides;
  riskOverridesByMarket: RiskOverridesByMarket;
  trades?: TradeRecord[];
  dryRun: boolean;
  tradesSinceIso: string;
  nowMs: number;
  entryHourEt: number | null;
};

export function createCycleContext(init: CycleContextInit): CycleContext {
  return {
    state: init.state,
    riskManager: init.riskManager,
    riskOverrides: init.riskOverrides,
    riskOverridesByMarket: init.riskOverridesByMarket,
    trades: init.trades ?? [],
    peakRoiByTicker: new Map(),
    priceHistoryMap: new Map(),
    spotDataMap: undefined,
    aiPriorTrades: null,
    alerts: [],
    persistence: createCyclePersistence(),
    dryRun: init.dryRun,
    tradesSinceIso: init.tradesSinceIso,
    nowMs: init.nowMs,
    entryHourEt: init.entryHourEt,
  };
}

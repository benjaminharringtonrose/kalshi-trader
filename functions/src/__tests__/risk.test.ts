import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  applyPaperTradeOverride,
  applyRiskOverrides,
  config,
  resetConfigCacheForTests,
} from "../config";
import { RiskManager } from "../bot/policy/risk";
import type { OpenPosition, PersistedState } from "../types";
import { etDayPrefix } from "../utils/pnl";

vi.mock("../persistence/firestore-persistence", () => ({
  saveState: vi.fn().mockResolvedValue(undefined),
}));

function baseState(overrides: Partial<PersistedState> = {}): PersistedState {
  const today = etDayPrefix();
  return {
    paused: false,
    dailyNetRealizedPnl: 0,
    lastResetDate: today,
    paperBalance: 10_000,
    scanCount: 0,
    lastScanAt: null,
    startedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("RiskManager.canTrade", () => {
  beforeEach(() => {
    resetConfigCacheForTests();
    applyRiskOverrides({
      maxOpenPositions: 5,
      maxPositionSize: 50,
      dailyLossLimit: 100,
      totalCapitalLimit: 500,
    });
  });

  it("blocks when paused", () => {
    const rm = new RiskManager(baseState({ paused: true }), []);
    expect(rm.canTrade(10).allowed).toBe(false);
  });

  it("blocks when max open positions reached", () => {
    const pos: OpenPosition[] = Array.from({ length: 5 }, (_, i) => ({
      ticker: `T${i}`,
      title: "",
      yesOrderId: "",
      noOrderId: "",
      yesClientOrderId: "",
      noClientOrderId: "",
      yesPrice: 0.5,
      noPrice: 0,
      yesContracts: 1,
      noContracts: 0,
      totalCost: 10,
      openedAt: new Date().toISOString(),
    }));
    const rm = new RiskManager(baseState(), pos);
    expect(rm.canTrade(10).allowed).toBe(false);
  });

  it("blocks when cost exceeds single-leg max trade limit", () => {
    const rm = new RiskManager(baseState(), []);
    const max = config.risk.maxPositionSize + 10;
    expect(rm.canTrade(max + 1).allowed).toBe(false);
  });

  it("blocks when daily loss limit used", () => {
    const rm = new RiskManager(
      baseState({ dailyNetRealizedPnl: -100 }),
      [],
    );
    expect(rm.canTrade(1).allowed).toBe(false);
  });

  it("uses per-prefix daily map when set", () => {
    const rm = new RiskManager(baseState({ dailyNetRealizedPnl: 0 }), []);
    const m = new Map<string, number>();
    m.set("KXBTC", -999);
    rm.setDailyRealizedPnlByPrefix(m);
    expect(
      rm.canTrade(1, { ticker: "KXBTC15M-foo-bar" }).allowed,
    ).toBe(false);
  });

  it("allows reasonable trade when rules pass", () => {
    const rm = new RiskManager(baseState(), []);
    expect(rm.canTrade(20).allowed).toBe(true);
  });
});

describe("RiskManager paper balance", () => {
  beforeEach(() => {
    resetConfigCacheForTests();
    applyPaperTradeOverride(true);
  });

  it("debits cost on entry and credits principal + pnl on settlement", () => {
    const rm = new RiskManager(baseState({ paperBalance: 1000 }), []);
    rm.recordTrade(5);
    expect(rm.getState().paperBalance).toBe(995);
    rm.recordSettlement(5, 5, []);
    expect(rm.getState().paperBalance).toBe(1005);
  });

  it("accumulates multiple entries then one settlement payout", () => {
    const rm = new RiskManager(baseState({ paperBalance: 1000 }), []);
    rm.recordTrade(5);
    rm.recordTrade(3);
    expect(rm.getState().paperBalance).toBe(992);
    rm.recordSettlement(2, 8, []);
    expect(rm.getState().paperBalance).toBe(1002);
  });

  it("skips paper balance when positionCost is omitted", () => {
    const rm = new RiskManager(baseState({ paperBalance: 1000 }), []);
    rm.recordTrade(5);
    rm.recordSettlement(5, undefined, []);
    expect(rm.getState().paperBalance).toBe(995);
  });
});

describe("RiskManager.getCapitalDeployed", () => {
  it("sums position costs", () => {
    const rm = new RiskManager(baseState(), [
      {
        ticker: "a",
        title: "",
        yesOrderId: "",
        noOrderId: "",
        yesClientOrderId: "",
        noClientOrderId: "",
        yesPrice: 0.5,
        noPrice: 0,
        yesContracts: 1,
        noContracts: 0,
        totalCost: 15,
        openedAt: new Date().toISOString(),
      },
      {
        ticker: "b",
        title: "",
        yesOrderId: "",
        noOrderId: "",
        yesClientOrderId: "",
        noClientOrderId: "",
        yesPrice: 0.5,
        noPrice: 0,
        yesContracts: 1,
        noContracts: 0,
        totalCost: 25,
        openedAt: new Date().toISOString(),
      },
    ]);
    expect(rm.getCapitalDeployed()).toBe(40);
  });
});

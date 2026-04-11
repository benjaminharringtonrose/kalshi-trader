import { describe, expect, it, vi, beforeEach } from "vitest";
import { applyRiskOverrides, config, resetConfigCacheForTests } from "../config";
import { RiskManager } from "../risk";
import type { OpenPosition, PersistedState } from "../types";

vi.mock("../firestore-persistence", () => ({
  saveState: vi.fn().mockResolvedValue(undefined),
  loadTrades: vi.fn().mockResolvedValue([]),
}));

function baseState(overrides: Partial<PersistedState> = {}): PersistedState {
  const today = new Date().toISOString().slice(0, 10);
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

  it("blocks when cost exceeds dual-leg max when dualLegArb", () => {
    const rm = new RiskManager(baseState(), []);
    const max = config.risk.maxPositionSize * 2 + 25;
    expect(
      rm.canTrade(max + 1, { dualLegArb: true }).allowed,
    ).toBe(false);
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

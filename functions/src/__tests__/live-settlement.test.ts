import { describe, expect, it, vi, beforeEach } from "vitest";
import type { OpenPosition, PersistedState, TradeRecord } from "../types";
import { etDayPrefix } from "../utils/pnl";

const updateTradesBatch = vi.fn().mockResolvedValue(undefined);
const deletePosition = vi.fn().mockResolvedValue(undefined);
const getMarketLiveOrHistorical = vi.fn();
const fetchRealSettlementPnl = vi.fn();
const reconcileSettlementPnlAgainstMarkets = vi.fn().mockResolvedValue({
  checked: 0,
  updated: 0,
  skipped: 0,
  details: [],
});

vi.mock("../persistence/firestore-persistence", () => ({
  updateTradesBatch: (...args: unknown[]) => updateTradesBatch(...args),
  deletePosition: (...args: unknown[]) => deletePosition(...args),
  saveState: vi.fn(),
}));

vi.mock("../services/kalshi-market-lookup", () => ({
  getMarketLiveOrHistorical: (...args: unknown[]) =>
    getMarketLiveOrHistorical(...args),
  marketHasBinaryOutcome: (m: { status?: string; result?: string | null }) => {
    const settled =
      m.status === "finalized" ||
      m.status === "determined" ||
      (m.result !== undefined && m.result !== null && m.result !== "");
    return settled && (m.result === "yes" || m.result === "no");
  },
}));

vi.mock("../services/kalshi-settlement-pnl", () => ({
  fetchRealSettlementPnl: (...args: unknown[]) =>
    fetchRealSettlementPnl(...args),
}));

vi.mock("../services/settlement-pnl-reconcile", async () => {
  const actual = await vi.importActual<
    typeof import("../services/settlement-pnl-reconcile")
  >("../services/settlement-pnl-reconcile");
  return {
    ...actual,
    reconcileSettlementPnlAgainstMarkets: (...args: unknown[]) =>
      reconcileSettlementPnlAgainstMarkets(...args),
  };
});

import {
  applyPaperTradeOverride,
  resetConfigCacheForTests,
} from "../config";
import { checkSettlements } from "../bot/settlement/live-settlement";
import { RiskManager } from "../bot/policy/risk";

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

function baseTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: "t1",
    ticker: "KX-TEST",
    title: "",
    yesOrderId: "",
    noOrderId: "",
    yesPrice: 0.5,
    noPrice: 0,
    yesContracts: 10,
    noContracts: 0,
    totalCost: 5,
    totalFees: 0.1,
    edgePct: 0,
    status: "open",
    pnl: null,
    settledAt: null,
    marketCloseAt: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function basePosition(overrides: Partial<OpenPosition> = {}): OpenPosition {
  return {
    ticker: "KX-TEST",
    title: "",
    yesOrderId: "",
    noOrderId: "",
    yesClientOrderId: "",
    noClientOrderId: "",
    yesPrice: 0.5,
    noPrice: 0,
    yesContracts: 10,
    noContracts: 0,
    totalCost: 5,
    openedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("checkSettlements (live)", () => {
  beforeEach(() => {
    updateTradesBatch.mockClear();
    deletePosition.mockClear();
    getMarketLiveOrHistorical.mockReset();
    fetchRealSettlementPnl.mockReset();
    reconcileSettlementPnlAgainstMarkets.mockClear();
  });

  it("settles per-trade with batch write when bot position + same-ticker external row are open", async () => {
    const pos = basePosition();
    const rm = new RiskManager(baseState(), [pos]);
    const botTrade = baseTrade({ id: "bot", external: false });
    const externalTrade = baseTrade({
      id: "ext",
      external: true,
      yesContracts: 0,
      noContracts: 5,
      totalCost: 3,
    });

    getMarketLiveOrHistorical.mockResolvedValue({
      status: "finalized",
      result: "yes",
    });

    await checkSettlements(rm, [botTrade, externalTrade]);

    // Single batch call covering both trades on the ticker.
    expect(updateTradesBatch).toHaveBeenCalledTimes(1);
    const batch = updateTradesBatch.mock.calls[0]![0] as Array<{
      id: string;
      patch: Partial<TradeRecord>;
    }>;
    expect(batch.map((b) => b.id).sort()).toEqual(["bot", "ext"]);
    // YES result: bot trade gets +5 (10 contracts − 5 cost); ext gets -3 (0 − 3).
    const botPatch = batch.find((b) => b.id === "bot")!.patch;
    const extPatch = batch.find((b) => b.id === "ext")!.patch;
    expect(botPatch.pnl).toBe(5);
    expect(extPatch.pnl).toBe(-3);
    expect(botPatch.status).toBe("settled");
    expect(extPatch.status).toBe("settled");
    expect(deletePosition).toHaveBeenCalledWith("KX-TEST");
  });

  it("uses one batched write per ticker (no N+1 updateTrade calls)", async () => {
    const rm = new RiskManager(baseState(), []);
    const t1 = baseTrade({ id: "a" });
    const t2 = baseTrade({ id: "b" });
    const t3 = baseTrade({ id: "c" });

    getMarketLiveOrHistorical.mockResolvedValue({
      status: "finalized",
      result: "yes",
    });

    await checkSettlements(rm, [t1, t2, t3]);

    expect(updateTradesBatch).toHaveBeenCalledTimes(1);
    const batch = updateTradesBatch.mock.calls[0]![0] as Array<{ id: string }>;
    expect(batch.map((b) => b.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("delegates null-PnL backfill to reconcileSettlementPnlAgainstMarkets", async () => {
    const rm = new RiskManager(baseState(), []);
    const settled = baseTrade({
      id: "null-pnl",
      status: "settled",
      pnl: null,
      settledAt: new Date().toISOString(),
    });
    // Market not finalized — only the null-PnL backfill path runs.
    getMarketLiveOrHistorical.mockResolvedValue({
      status: "active",
      result: null,
    });

    await checkSettlements(rm, [settled]);

    expect(reconcileSettlementPnlAgainstMarkets).toHaveBeenCalledTimes(1);
  });

  it("credits paper balance for positionless bot trades on settlement", async () => {
    resetConfigCacheForTests();
    applyPaperTradeOverride(true);
    const rm = new RiskManager(baseState({ paperBalance: 1000 }), []);
    rm.recordTrade(5);
    const trade = baseTrade({ id: "orphan", totalCost: 5, yesContracts: 10 });

    getMarketLiveOrHistorical.mockResolvedValue({
      status: "finalized",
      result: "yes",
    });

    await checkSettlements(rm, [trade]);

    expect(rm.getState().paperBalance).toBe(1005);
  });

  it("skips settled state changes when market hasn't finalized", async () => {
    const rm = new RiskManager(baseState(), [basePosition()]);
    const trade = baseTrade();
    getMarketLiveOrHistorical.mockResolvedValue({
      status: "active",
      result: null,
    });

    await checkSettlements(rm, [trade]);
    expect(updateTradesBatch).not.toHaveBeenCalled();
    expect(deletePosition).not.toHaveBeenCalled();
  });
});

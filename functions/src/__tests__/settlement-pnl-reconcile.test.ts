import { describe, expect, it, vi, beforeEach } from "vitest";
import type { TradeRecord } from "../types";
import {
  allocateSettlementPnlAcrossTrades,
  isEarlyExitSettledTrade,
} from "../services/kalshi-settlement-pnl";
import {
  computeTradeSettlementPnl,
  reconcileSettlementPnlAgainstMarkets,
} from "../services/settlement-pnl-reconcile";

const updateTradesBatch = vi.fn().mockResolvedValue(undefined);

vi.mock("../persistence/firestore-persistence", () => ({
  updateTradesBatch: (...args: unknown[]) => updateTradesBatch(...args),
  loadState: vi.fn(),
  loadTrades: vi.fn(),
  loadPositions: vi.fn(),
  saveState: vi.fn(),
  saveRisk: vi.fn(),
}));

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
    status: "settled",
    pnl: 2,
    settledAt: "2026-01-01T00:00:00Z",
    marketCloseAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("isEarlyExitSettledTrade", () => {
  it("detects Kalshi app sell-close marker", () => {
    expect(
      isEarlyExitSettledTrade(
        baseTrade({ entryReason: "foo | closed via Kalshi app sync" }),
      ),
    ).toBe(true);
  });

  it("returns false for normal settlement", () => {
    expect(isEarlyExitSettledTrade(baseTrade({ entryReason: "momentum" }))).toBe(
      false,
    );
  });
});

describe("allocateSettlementPnlAcrossTrades", () => {
  it("allocates by cost share across multiple trades", () => {
    const a = baseTrade({ id: "a", totalCost: 3 });
    const b = baseTrade({ id: "b", totalCost: 1 });
    const map = allocateSettlementPnlAcrossTrades([a, b], 8);
    expect(map.get("a")).toBe(6);
    expect(map.get("b")).toBe(2);
  });
});

describe("reconcileSettlementPnlAgainstMarkets", () => {
  beforeEach(() => {
    updateTradesBatch.mockClear();
  });

  it("uses Kalshi settlement API P&L when available", async () => {
    const trade = baseTrade({ pnl: 99 });
    const fetchMarket = vi.fn();
    const fetchRealSettlement = vi.fn().mockResolvedValue({
      pnl: 4.5,
      revenueDollars: 10,
      costDollars: 5.5,
    });

    const result = await reconcileSettlementPnlAgainstMarkets(
      [trade],
      fetchMarket,
      { fetchRealSettlement },
    );

    expect(fetchRealSettlement).toHaveBeenCalledWith("KX-TEST");
    expect(fetchMarket).not.toHaveBeenCalled();
    expect(updateTradesBatch).toHaveBeenCalled();
    expect(result.updated).toBe(1);
    expect(result.details[0]).toMatchObject({
      tradeId: "t1",
      oldPnl: 99,
      newPnl: 4.5,
      source: "kalshi",
    });
  });

  it("does not overwrite early-exit trades", async () => {
    const trade = baseTrade({
      pnl: 1.25,
      entryReason: "closed via Kalshi app sync",
    });
    const fetchRealSettlement = vi.fn().mockResolvedValue({
      pnl: 9,
      revenueDollars: 10,
      costDollars: 1,
    });

    const result = await reconcileSettlementPnlAgainstMarkets(
      [trade],
      vi.fn(),
      { fetchRealSettlement },
    );

    expect(fetchRealSettlement).not.toHaveBeenCalled();
    expect(updateTradesBatch).not.toHaveBeenCalled();
    expect(result.updated).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("backfills null P&L with computed fallback when Kalshi data missing", async () => {
    const trade = baseTrade({ pnl: null });
    const fetchMarket = vi.fn().mockResolvedValue({ result: "yes" });
    const fetchRealSettlement = vi.fn().mockResolvedValue(null);

    const result = await reconcileSettlementPnlAgainstMarkets(
      [trade],
      fetchMarket,
      { fetchRealSettlement },
    );

    const expected = computeTradeSettlementPnl(trade, "yes");
    expect(result.updated).toBe(1);
    expect(result.details[0]).toMatchObject({
      newPnl: expected,
      source: "computed",
    });
  });

  it("does not overwrite existing P&L when Kalshi data missing", async () => {
    const trade = baseTrade({ pnl: 3 });
    const fetchMarket = vi.fn().mockResolvedValue({ result: "yes" });
    const fetchRealSettlement = vi.fn().mockResolvedValue(null);

    const result = await reconcileSettlementPnlAgainstMarkets(
      [trade],
      fetchMarket,
      { fetchRealSettlement },
    );

    expect(result.updated).toBe(0);
    expect(updateTradesBatch).not.toHaveBeenCalled();
  });
});

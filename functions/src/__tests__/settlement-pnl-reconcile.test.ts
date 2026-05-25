import { describe, expect, it, vi, beforeEach } from "vitest";
import type { TradeRecord } from "../types";
import {
  allocateSettlementPnlAcrossTrades,
  isEarlyExitSettledTrade,
} from "../services/kalshi-settlement-pnl";
import {
  computeTradeSettlementPnl,
  firestoreCostMatchesKalshiSettlement,
  reconcileSettlementPnlAgainstMarkets,
  tradeNeedsComputedMarketFallback,
  tradesEligibleForKalshiTickerSettlement,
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

describe("tradeNeedsComputedMarketFallback", () => {
  it("flags external trade with implausible P&L", () => {
    expect(
      tradeNeedsComputedMarketFallback(
        baseTrade({ external: true, pnl: -5000, totalCost: 5 }),
      ),
    ).toBe(true);
  });

  it("skips external trade with plausible P&L", () => {
    expect(
      tradeNeedsComputedMarketFallback(
        baseTrade({ external: true, pnl: 4.5, totalCost: 5 }),
      ),
    ).toBe(false);
  });

  it("flags bot trade with ticker-bleed P&L", () => {
    expect(
      tradeNeedsComputedMarketFallback(
        baseTrade({ pnl: -104.16, totalCost: 45.52, yesContracts: 62 }),
      ),
    ).toBe(true);
  });

  it("skips bot trade with plausible full loss", () => {
    expect(
      tradeNeedsComputedMarketFallback(
        baseTrade({ pnl: -5, totalCost: 5, yesContracts: 10 }),
      ),
    ).toBe(false);
  });
});

describe("reconcileSettlementPnlAgainstMarkets", () => {
  beforeEach(() => {
    updateTradesBatch.mockClear();
  });

  it("uses Kalshi settlement API P&L when available", async () => {
    const trade = baseTrade({ pnl: 99 });
    const fetchMarket = vi.fn();
    const settlementByTicker = new Map([
      [
        "KX-TEST",
        { pnl: 4.5, revenueDollars: 10, costDollars: 5 },
      ],
    ]);

    const result = await reconcileSettlementPnlAgainstMarkets(
      [trade],
      fetchMarket,
      { settlementByTicker },
    );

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
    const settlementByTicker = new Map([
      ["KX-TEST", { pnl: 9, revenueDollars: 10, costDollars: 1 }],
    ]);

    const result = await reconcileSettlementPnlAgainstMarkets(
      [trade],
      vi.fn(),
      { settlementByTicker },
    );

    expect(updateTradesBatch).not.toHaveBeenCalled();
    expect(result.updated).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("backfills null P&L with computed fallback when Kalshi data missing", async () => {
    const trade = baseTrade({ pnl: null });
    const fetchMarket = vi.fn().mockResolvedValue({ result: "yes" });
    const result = await reconcileSettlementPnlAgainstMarkets(
      [trade],
      fetchMarket,
      { settlementByTicker: new Map() },
    );

    const expected = computeTradeSettlementPnl(trade, "yes");
    expect(result.updated).toBe(1);
    expect(result.details[0]).toMatchObject({
      newPnl: expected,
      source: "computed",
    });
  });

  it("assigns Kalshi settlement P&L to external import rows when costs align", async () => {
    const ext = baseTrade({
      id: "ext",
      external: true,
      pnl: 1.34,
      totalCost: 5,
    });
    const settlementByTicker = new Map([
      ["KX-TEST", { pnl: 4.5, revenueDollars: 10, costDollars: 5 }],
    ]);

    const result = await reconcileSettlementPnlAgainstMarkets(
      [ext],
      vi.fn(),
      { settlementByTicker },
    );

    expect(result.updated).toBe(1);
    expect(result.details[0]).toMatchObject({
      tradeId: "ext",
      newPnl: 4.5,
      source: "kalshi",
    });
  });

  it("allocates Kalshi settlement across mixed bot + external trades by cost share", async () => {
    const bot = baseTrade({ id: "bot", pnl: 0.5, totalCost: 20 });
    const ext = baseTrade({
      id: "ext",
      external: true,
      pnl: 1.34,
      totalCost: 300,
      yesContracts: 310,
    });
    const settlementByTicker = new Map([
      ["KX-TEST", { pnl: 11.18, revenueDollars: 331.7, costDollars: 320 }],
    ]);

    const result = await reconcileSettlementPnlAgainstMarkets(
      [bot, ext],
      vi.fn(),
      { settlementByTicker },
    );

    expect(result.updated).toBe(2);
    const botDetail = result.details.find((d) => d.tradeId === "bot");
    const extDetail = result.details.find((d) => d.tradeId === "ext");
    expect(botDetail).toBeDefined();
    expect(extDetail).toBeDefined();
    const totalAllocated = botDetail!.newPnl + extDetail!.newPnl;
    expect(Math.abs(totalAllocated - 11.18)).toBeLessThan(0.02);
    expect(extDetail!.newPnl).toBeGreaterThan(botDetail!.newPnl);
  });

  it("repairs external trade with implausible P&L via computed fallback when no settlement", async () => {
    const ext = baseTrade({
      id: "ext",
      external: true,
      pnl: -5000,
      totalCost: 5,
      yesContracts: 10,
      noContracts: 5,
    });
    const fetchMarket = vi.fn().mockResolvedValue({ result: "yes" });

    const result = await reconcileSettlementPnlAgainstMarkets(
      [ext],
      fetchMarket,
      { settlementByTicker: new Map() },
    );

    expect(result.updated).toBe(1);
    expect(result.details[0]).toMatchObject({
      tradeId: "ext",
      oldPnl: -5000,
      newPnl: 5,
      source: "computed",
    });
  });

  it("skips Kalshi ticker P&L when Firestore costs do not match settlement", async () => {
    const bot = baseTrade({ id: "bot", pnl: 2, totalCost: 5 });
    const settlementByTicker = new Map([
      ["KX-TEST", { pnl: -5000, revenueDollars: 0, costDollars: 5000 }],
    ]);

    const result = await reconcileSettlementPnlAgainstMarkets(
      [bot],
      vi.fn(),
      { settlementByTicker },
    );

    expect(result.updated).toBe(0);
    expect(tradesEligibleForKalshiTickerSettlement([bot])).toHaveLength(1);
    expect(
      firestoreCostMatchesKalshiSettlement(
        [bot],
        settlementByTicker.get("KX-TEST")!,
      ),
    ).toBe(false);
  });

  it("does not overwrite existing P&L when Kalshi data missing", async () => {
    const trade = baseTrade({ pnl: 3 });
    const fetchMarket = vi.fn().mockResolvedValue({ result: "yes" });
    const result = await reconcileSettlementPnlAgainstMarkets(
      [trade],
      fetchMarket,
      { settlementByTicker: new Map() },
    );

    expect(result.updated).toBe(0);
    expect(updateTradesBatch).not.toHaveBeenCalled();
  });
});

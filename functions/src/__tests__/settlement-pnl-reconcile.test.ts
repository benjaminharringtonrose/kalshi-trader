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

  it("recomputes pnl per-trade from market result + contracts (Kalshi ticker total is not cost-share allocated)", async () => {
    const trade = baseTrade({ pnl: 99 });
    const fetchMarket = vi
      .fn()
      .mockResolvedValue({ result: "yes", status: "finalized" });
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

    expect(updateTradesBatch).toHaveBeenCalled();
    expect(result.updated).toBe(1);
    // YES wins, 10 contracts at $1 each − totalCost 5 = +5
    expect(result.details[0]).toMatchObject({
      tradeId: "t1",
      oldPnl: 99,
      newPnl: 5,
      source: "computed",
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

  it("recomputes pnl per-trade for external import rows (no cost-share)", async () => {
    const ext = baseTrade({
      id: "ext",
      external: true,
      pnl: 1.34,
      totalCost: 5,
    });
    const settlementByTicker = new Map([
      ["KX-TEST", { pnl: 4.5, revenueDollars: 10, costDollars: 5 }],
    ]);
    const fetchMarket = vi
      .fn()
      .mockResolvedValue({ result: "yes", status: "finalized" });

    const result = await reconcileSettlementPnlAgainstMarkets(
      [ext],
      fetchMarket,
      { settlementByTicker },
    );

    expect(result.updated).toBe(1);
    expect(result.details[0]).toMatchObject({
      tradeId: "ext",
      // yes wins: 10 yesContracts − 5 cost = 5
      newPnl: 5,
      source: "computed",
    });
  });

  it("on mixed yes/no trades on the same ticker: each trade gets its own per-leg pnl (no cost-share allocation)", async () => {
    // This is the bug that produced phantom losses: same ticker, opposite
    // legs, ticker total is small (net) but cost-share would put the bulk on
    // the higher-cost trade — flipping the winning leg into a recorded loss.
    const yesTrade = baseTrade({
      id: "yes-trade",
      yesContracts: 861.98,
      noContracts: 0,
      totalCost: 39.4,
      pnl: -38.96, // stored from previous buggy cost-share allocation
      external: true,
      strategy: "kalshi-app",
    });
    const noTrade = baseTrade({
      id: "no-trade",
      yesContracts: 0,
      noContracts: 1140.4,
      totalCost: 989.81,
      pnl: -988.79, // stored from previous buggy cost-share allocation
      external: true,
      strategy: "kalshi-app",
    });
    const settlementByTicker = new Map([
      ["KX-TEST", { pnl: -1027.75, revenueDollars: 0, costDollars: 1027.75 }],
    ]);
    const fetchMarket = vi
      .fn()
      .mockResolvedValue({ result: "yes", status: "finalized" });

    const result = await reconcileSettlementPnlAgainstMarkets(
      [yesTrade, noTrade],
      fetchMarket,
      { settlementByTicker },
    );

    const yesDetail = result.details.find((d) => d.tradeId === "yes-trade");
    const noDetail = result.details.find((d) => d.tradeId === "no-trade");
    expect(yesDetail).toBeDefined();
    expect(noDetail).toBeDefined();
    // YES won: 861.98 − 39.4 = +822.58
    expect(yesDetail!.newPnl).toBe(822.58);
    // NO lost: 0 − 989.81 = -989.81
    expect(noDetail!.newPnl).toBe(-989.81);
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

  it("recomputes from market result even when Kalshi ticker total exists but is unrelated", async () => {
    // Old behavior would skip-Kalshi-and-stop when costs misalign; new
    // behavior always recomputes per-trade from market result.
    const bot = baseTrade({ id: "bot", pnl: 2, totalCost: 5 });
    const settlementByTicker = new Map([
      ["KX-TEST", { pnl: -5000, revenueDollars: 0, costDollars: 5000 }],
    ]);
    const fetchMarket = vi
      .fn()
      .mockResolvedValue({ result: "yes", status: "finalized" });

    const result = await reconcileSettlementPnlAgainstMarkets(
      [bot],
      fetchMarket,
      { settlementByTicker },
    );

    // 10 yesContracts − 5 cost = +5; should overwrite the 2 currently stored.
    expect(result.updated).toBe(1);
    expect(result.details[0]).toMatchObject({ newPnl: 5, source: "computed" });
    expect(tradesEligibleForKalshiTickerSettlement([bot])).toHaveLength(1);
    expect(
      firestoreCostMatchesKalshiSettlement(
        [bot],
        settlementByTicker.get("KX-TEST")!,
      ),
    ).toBe(false);
  });

  it("does not overwrite existing P&L when market result is unavailable", async () => {
    const trade = baseTrade({ pnl: 3 });
    const fetchMarket = vi.fn().mockResolvedValue({ result: null });
    const result = await reconcileSettlementPnlAgainstMarkets(
      [trade],
      fetchMarket,
      { settlementByTicker: new Map() },
    );

    expect(result.updated).toBe(0);
    expect(updateTradesBatch).not.toHaveBeenCalled();
  });
});

import { describe, expect, test, vi } from "vitest";
import type { TradeRecord } from "../types";
import {
  enrichTradesSpotAtEntry,
  tradeNeedsSpotEntryBackfill,
} from "../bot/cycle/trade-spot-entry-enrichment";
import type { CoinbaseService } from "../services/coinbase-service";

function trade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: "t1",
    ticker: "KXBTC-1",
    title: "BTC above $100000",
    yesOrderId: "y",
    noOrderId: "",
    yesPrice: 0.6,
    noPrice: 0,
    yesContracts: 10,
    noContracts: 0,
    totalCost: 6,
    totalFees: 0.1,
    edgePct: 5,
    status: "settled",
    pnl: 1,
    settledAt: "2026-01-01T12:00:00.000Z",
    marketCloseAt: "2026-01-01T12:15:00.000Z",
    createdAt: "2026-01-01T12:00:00.000Z",
    ...overrides,
  };
}

describe("trade-spot-entry-enrichment", () => {
  test("tradeNeedsSpotEntryBackfill when rsi or momentum missing", () => {
    expect(tradeNeedsSpotEntryBackfill(trade())).toBe(true);
    expect(
      tradeNeedsSpotEntryBackfill(
        trade({
          entryRsi: 55,
          entrySpotMomentumPct: 0,
          entrySpotVsStrikePct: 0,
          entryVolumeTrend: 1.2,
          entryAtrPct: 0.5,
          entryEmaCrossAligned: 0,
        }),
      ),
    ).toBe(false);
  });

  test("strike pct not required when title has no parseable strike", () => {
    expect(
      tradeNeedsSpotEntryBackfill(
        trade({
          title: "Custom market title",
          entryRsi: 55,
          entrySpotMomentumPct: 0.1,
          entryVolumeTrend: 1,
          entryAtrPct: 0.2,
          entryEmaCrossAligned: 1,
        }),
      ),
    ).toBe(false);
  });

  test("enrichTradesSpotAtEntry fills missing fields and returns patches", async () => {
    const coinbase = {
      getCandlesEndingAt: vi.fn().mockResolvedValue([
        { start: 0, open: 100, high: 101, low: 99, close: 100, volume: 1 },
        { start: 60, open: 100, high: 102, low: 99, close: 101, volume: 1 },
      ]),
    } as unknown as CoinbaseService;

    const row = trade();
    const result = await enrichTradesSpotAtEntry({
      trades: [row],
      coinbase,
      maxFetches: 5,
    });

    expect(result.enrichedCount).toBe(1);
    expect(row.entryRsi).toBeGreaterThan(0);
    expect(row.entrySpotMomentumPct).toBeDefined();
    expect(row.entrySpotVsStrikePct).toBeDefined();
    expect(result.patches[0]!.id).toBe("t1");
  });

  test("seed candleCache skips duplicate Coinbase fetches", async () => {
    const getCandlesEndingAt = vi.fn().mockResolvedValue([
      { start: 0, open: 100, high: 101, low: 99, close: 100, volume: 1 },
      { start: 60, open: 100, high: 102, low: 99, close: 101, volume: 1 },
    ]);
    const coinbase = { getCandlesEndingAt } as unknown as CoinbaseService;
    const candleCache = new Map();

    await enrichTradesSpotAtEntry({ trades: [trade()], coinbase, candleCache });
    await enrichTradesSpotAtEntry({
      trades: [trade({ id: "t2" })],
      coinbase,
      candleCache,
    });

    expect(getCandlesEndingAt).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it } from "vitest";
import {
  sumSettledPnlForEtDay,
  sumSettledPnlForUtcDay,
  utcDayPrefix,
  ymdInEastern,
} from "../utils/pnl";
import type { TradeRecord } from "../types";

function trade(partial: Partial<TradeRecord> & Pick<TradeRecord, "id">): TradeRecord {
  return {
    ticker: "T",
    title: "",
    yesOrderId: "",
    noOrderId: "",
    yesPrice: 0,
    noPrice: 0,
    yesContracts: 0,
    noContracts: 0,
    totalCost: 0,
    totalFees: 0,
    edgePct: 0,
    status: "settled",
    pnl: 0,
    settledAt: null,
    marketCloseAt: null,
    createdAt: "",
    ...partial,
  };
}

describe("utcDayPrefix", () => {
  it("returns YYYY-MM-DD in UTC", () => {
    expect(utcDayPrefix("2026-04-11T15:30:00.000Z")).toBe("2026-04-11");
  });
});

describe("ymdInEastern", () => {
  it("maps UTC instants to Eastern calendar date (EDT)", () => {
    // 2026-04-11 04:00 UTC = 2026-04-11 00:00 US/Eastern (EDT)
    expect(ymdInEastern("2026-04-11T04:00:00.000Z")).toBe("2026-04-11");
    // 2026-04-11 03:00 UTC = still 2026-04-10 evening Eastern
    expect(ymdInEastern("2026-04-11T03:00:00.000Z")).toBe("2026-04-10");
  });
});

describe("sumSettledPnlForEtDay", () => {
  it("sums settled trades for the given Eastern calendar day", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "1",
        pnl: 1,
        settledAt: "2026-04-11T04:00:00.000Z",
        status: "settled",
      }),
      trade({
        id: "2",
        pnl: 2,
        settledAt: "2026-04-11T12:00:00.000Z",
        status: "settled",
      }),
      trade({
        id: "3",
        pnl: 99,
        settledAt: "2026-04-11T03:00:00.000Z",
        status: "settled",
      }),
    ];
    expect(sumSettledPnlForEtDay(trades, "2026-04-11")).toBe(3);
  });

  it("includes external trades by default", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "bot",
        pnl: 1,
        settledAt: "2026-04-11T12:00:00.000Z",
        status: "settled",
      }),
      trade({
        id: "ext",
        pnl: 5,
        settledAt: "2026-04-11T12:00:00.000Z",
        status: "settled",
        external: true,
      }),
    ];
    expect(sumSettledPnlForEtDay(trades, "2026-04-11")).toBe(6);
  });

  it("excludeExternal: true skips Kalshi-app import rows (bot risk metric)", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "bot",
        pnl: 1,
        settledAt: "2026-04-11T12:00:00.000Z",
        status: "settled",
      }),
      trade({
        id: "ext-flag",
        pnl: 5,
        settledAt: "2026-04-11T12:00:00.000Z",
        status: "settled",
        external: true,
      }),
      trade({
        id: "ext-strategy",
        pnl: 7,
        settledAt: "2026-04-11T12:00:00.000Z",
        status: "settled",
        strategy: "kalshi-app",
      }),
    ];
    expect(
      sumSettledPnlForEtDay(trades, "2026-04-11", { excludeExternal: true }),
    ).toBe(1);
  });
});

describe("sumSettledPnlForUtcDay", () => {
  it("sums settled trades for the given UTC day", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "1",
        pnl: 1.23,
        settledAt: "2026-04-11T12:00:00.000Z",
        status: "settled",
      }),
      trade({
        id: "2",
        pnl: 2,
        settledAt: "2026-04-11T23:59:59.999Z",
        status: "settled",
      }),
      trade({
        id: "3",
        pnl: 99,
        settledAt: "2026-04-10T12:00:00.000Z",
        status: "settled",
      }),
      trade({ id: "4", pnl: 5, status: "open" }),
    ];
    expect(sumSettledPnlForUtcDay(trades, "2026-04-11")).toBe(3.23);
  });

  it("ignores null pnl or missing settledAt", () => {
    const trades: TradeRecord[] = [
      trade({
        id: "1",
        pnl: null,
        settledAt: "2026-04-11T12:00:00.000Z",
        status: "settled",
      }),
      trade({
        id: "2",
        pnl: 1,
        settledAt: null,
        status: "settled",
      }),
    ];
    expect(sumSettledPnlForUtcDay(trades, "2026-04-11")).toBe(0);
  });
});

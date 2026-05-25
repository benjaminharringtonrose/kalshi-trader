import { describe, expect, it } from "vitest";
import type { Market } from "kalshi-typescript";
import {
  coinFlipMatchesMid,
  marketCloseUnixSec,
  marketEligibleForNewEntriesAfterOpen,
  parseOrderbook,
  yesMidFromMarket,
} from "../bot/market/scanner";

describe("parseOrderbook", () => {
  it("parses ladders and picks best bids at end of sorted arrays", () => {
    const ob = parseOrderbook(
      [
        ["0.40", "1"],
        ["0.45", "2"],
      ],
      [
        ["0.50", "3"],
        ["0.55", "4"],
      ],
    );
    expect(ob.bestYesBid?.price).toBe(0.45);
    expect(ob.bestNoBid?.price).toBe(0.55);
  });
});

describe("marketEligibleForNewEntriesAfterOpen", () => {
  it("allows when minMinutesAfterOpen is 0", () => {
    expect(marketEligibleForNewEntriesAfterOpen(undefined, Date.now(), 0)).toBe(
      true,
    );
  });

  it("blocks until window elapses", () => {
    const openMs = Date.now();
    expect(
      marketEligibleForNewEntriesAfterOpen(
        new Date(openMs).toISOString(),
        openMs + 30_000,
        2,
      ),
    ).toBe(false);
    expect(
      marketEligibleForNewEntriesAfterOpen(
        new Date(openMs).toISOString(),
        openMs + 130_000,
        2,
      ),
    ).toBe(true);
  });
});

describe("marketCloseUnixSec", () => {
  it("returns unix seconds", () => {
    const m = { close_time: "2026-01-15T12:00:00.000Z" } as Market;
    expect(marketCloseUnixSec(m)).toBe(Math.floor(Date.parse("2026-01-15T12:00:00.000Z") / 1000));
  });
});

describe("yesMidFromMarket", () => {
  it("returns mid when bid/ask valid", () => {
    const m = {
      yes_bid_dollars: "0.48",
      yes_ask_dollars: "0.52",
      last_price_dollars: "0",
    } as Market;
    expect(yesMidFromMarket(m)).toBeCloseTo(0.5);
  });
});

describe("coinFlipMatchesMid", () => {
  it("allows any mid when maxDeviation <= 0", () => {
    expect(coinFlipMatchesMid(0.1, 0)).toBe(true);
  });

  it("checks distance from 0.5", () => {
    expect(coinFlipMatchesMid(0.5, 0.01)).toBe(true);
    expect(coinFlipMatchesMid(0.4, 0.01)).toBe(false);
  });
});

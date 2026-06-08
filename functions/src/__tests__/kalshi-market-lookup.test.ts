import { describe, expect, it, vi, beforeEach } from "vitest";
import type { Market } from "kalshi-typescript";

const getMarket = vi.fn();
const getHistoricalMarket = vi.fn();

vi.mock("../services/kalshi-service", () => ({
  getMarketApi: () => ({ getMarket }),
  getHistoricalApi: () => ({ getHistoricalMarket }),
}));

vi.mock("../services/kalshi-response-validation", () => ({
  validateGetMarketResponse: (data: { market: Market }) => data,
}));

vi.mock("../services/kalshi-rate-limit", () => ({
  isRateLimitedError: () => false,
  throttleKalshiRest: <T>(fn: () => T) => fn(),
  withRateLimitRetries: (_label: string, fn: () => unknown) => fn(),
}));

function openMarket(ticker: string): Market {
  return {
    ticker,
    status: "active",
    result: "",
  } as Market;
}

function settledMarket(ticker: string, result: "yes" | "no"): Market {
  return {
    ticker,
    status: "finalized",
    result,
  } as Market;
}

describe("getMarketLiveOrHistorical cache", () => {
  beforeEach(() => {
    vi.resetModules();
    getMarket.mockReset();
    getHistoricalMarket.mockReset();
  });

  it("does not reuse an open market snapshot after settlement", async () => {
    const ticker = "KXBTC15M-TEST";
    getMarket
      .mockResolvedValueOnce({ data: { market: openMarket(ticker) } })
      .mockResolvedValueOnce({ data: { market: settledMarket(ticker, "yes") } });
    getHistoricalMarket.mockRejectedValue(new Error("not archived yet"));

    const { getMarketLiveOrHistorical } = await import(
      "../services/kalshi-market-lookup"
    );

    const first = await getMarketLiveOrHistorical(ticker);
    expect(first.status).toBe("active");

    const second = await getMarketLiveOrHistorical(ticker);
    expect(second.status).toBe("finalized");
    expect(second.result).toBe("yes");
    expect(getMarket).toHaveBeenCalledTimes(2);
  });

  it("caches finalized markets for reuse", async () => {
    const ticker = "KXBTC15M-DONE";
    getMarket.mockResolvedValue({
      data: { market: settledMarket(ticker, "no") },
    });

    const { getMarketLiveOrHistorical } = await import(
      "../services/kalshi-market-lookup"
    );

    await getMarketLiveOrHistorical(ticker);
    await getMarketLiveOrHistorical(ticker);

    expect(getMarket).toHaveBeenCalledTimes(1);
  });
});

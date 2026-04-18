import { describe, expect, it } from "vitest";
import type { Market } from "kalshi-typescript";
import { config, resetConfigCacheForTests } from "../config";
import { evaluateCandidate } from "../evaluator";
import type { MarketCandidate, ParsedOrderbook } from "../scanner";

function mkMarket(overrides: Partial<Market> = {}): Market {
  const close = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const open = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  return {
    ticker: "KXBTC15M-TEST",
    event_ticker: "E",
    market_type: "binary",
    close_time: close,
    open_time: open,
    notional_value_dollars: "1",
    volume_fp: "50000",
    yes_sub_title: "Y",
    no_sub_title: "N",
    status: "open",
    yes_bid_dollars: "0.48",
    yes_ask_dollars: "0.52",
    last_price_dollars: "0.5",
    ...overrides,
  } as Market;
}

/** Tight book so implied asks sum well below $1 (arb edge after fees). */
function mkBook(): ParsedOrderbook {
  return {
    yesBids: [{ price: 0.55, count: 50_000 }],
    noBids: [{ price: 0.6, count: 50_000 }],
    bestYesBid: { price: 0.55, count: 50_000 },
    bestNoBid: { price: 0.6, count: 50_000 },
  };
}

describe("evaluateCandidate", () => {
  it("returns no signal when orderbook incomplete", () => {
    const candidate: MarketCandidate = {
      market: mkMarket(),
      orderbook: {
        yesBids: [],
        noBids: [],
        bestYesBid: null,
        bestNoBid: { price: 0.5, count: 1 },
      },
    };
    const { signal } = evaluateCandidate(candidate, []);
    expect(signal).toBeNull();
  });

  it("returns signal when arb edge is sufficient and depth ok", () => {
    const candidate: MarketCandidate = {
      market: mkMarket(),
      orderbook: mkBook(),
    };
    const { scanned, signal } = evaluateCandidate(candidate, []);
    expect(scanned.hasSignal).toBe(true);
    expect(signal).not.toBeNull();
    expect(signal!.ticker).toBe("KXBTC15M-TEST");
  });

  it("honors signalCfg minLegImpliedAsk for the scan gate", () => {
    resetConfigCacheForTests();
    const candidate: MarketCandidate = {
      market: mkMarket(),
      orderbook: mkBook(),
    };
    const tightMinLeg = { ...config.signal, minLegImpliedAsk: 0.99 };
    const { signal } = evaluateCandidate(candidate, [], tightMinLeg);
    expect(signal).toBeNull();
  });

  it("skips when already in open positions", () => {
    const candidate: MarketCandidate = {
      market: mkMarket(),
      orderbook: mkBook(),
    };
    const { signal } = evaluateCandidate(candidate, [
      {
        ticker: "KXBTC15M-TEST",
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
      },
    ]);
    expect(signal).toBeNull();
  });
});

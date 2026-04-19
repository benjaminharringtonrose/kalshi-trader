import { describe, expect, it } from "vitest";
import {
  KalshiResponseValidationError,
  validateGetMarketOrderbookResponse,
  validateGetMarketsResponse,
} from "../services/kalshi-response-validation";

const minimalMarket = {
  ticker: "T-1",
  event_ticker: "E",
  market_type: "binary",
  close_time: "2026-01-01T00:00:00Z",
  notional_value_dollars: "1",
  volume_fp: "100",
  yes_sub_title: "Y",
  no_sub_title: "N",
  status: "open",
};

describe("validateGetMarketsResponse", () => {
  it("accepts valid payload", () => {
    const r = validateGetMarketsResponse({
      markets: [minimalMarket],
      cursor: "",
    });
    expect(r.markets).toHaveLength(1);
    expect(r.markets[0]!.ticker).toBe("T-1");
  });

  it("throws on invalid structure", () => {
    expect(() => validateGetMarketsResponse(null)).toThrow(
      KalshiResponseValidationError,
    );
    expect(() =>
      validateGetMarketsResponse({ markets: "bad" }),
    ).toThrow(KalshiResponseValidationError);
  });
});

describe("validateGetMarketOrderbookResponse", () => {
  it("accepts yes/no dollar ladders", () => {
    const r = validateGetMarketOrderbookResponse({
      orderbook_fp: {
        yes_dollars: [["0.55", "10"]],
        no_dollars: [["0.44", "12"]],
      },
    });
    expect(r.orderbook_fp.yes_dollars[0]).toEqual(["0.55", "10"]);
  });

  it("throws when row is not length 2", () => {
    expect(() =>
      validateGetMarketOrderbookResponse({
        orderbook_fp: {
          yes_dollars: [["0.55"]],
          no_dollars: [],
        },
      }),
    ).toThrow(KalshiResponseValidationError);
  });
});

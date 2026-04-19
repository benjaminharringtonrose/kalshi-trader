import { describe, expect, it } from "vitest";
import { KALSHI_PREFIX_TO_COINBASE } from "../services/coinbase-service";

describe("KALSHI_PREFIX_TO_COINBASE", () => {
  it("maps core Kalshi prefixes to USD products", () => {
    expect(KALSHI_PREFIX_TO_COINBASE["KXBTC"]).toBe("BTC-USD");
    expect(KALSHI_PREFIX_TO_COINBASE["KXETH"]).toBe("ETH-USD");
    expect(KALSHI_PREFIX_TO_COINBASE["KXBNB"]).toBe("BNB-USD");
  });
});

import { describe, expect, it } from "vitest";
import { KALSHI_PREFIX_TO_POLY_KEYWORDS } from "../services/polymarket-service";

describe("KALSHI_PREFIX_TO_POLY_KEYWORDS", () => {
  it("has keyword lists for major assets", () => {
    expect(KALSHI_PREFIX_TO_POLY_KEYWORDS["KXBTC"]?.length).toBeGreaterThan(0);
    expect(KALSHI_PREFIX_TO_POLY_KEYWORDS["KXETH"]?.length).toBeGreaterThan(0);
  });
});

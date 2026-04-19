import { describe, expect, it } from "vitest";
import {
  kalshiSidePriceCentsError,
  parseKalshiOrderDollars,
  priceDollarsToKalshiCents,
} from "../services/kalshi-order-params";

describe("priceDollarsToKalshiCents", () => {
  it("rounds to integer cents", () => {
    expect(priceDollarsToKalshiCents(0.505)).toBe(51);
    expect(priceDollarsToKalshiCents(0.5)).toBe(50);
  });
});

describe("kalshiSidePriceCentsError", () => {
  it("accepts 1–99 integer cents", () => {
    expect(kalshiSidePriceCentsError(50, "yes_price")).toBeNull();
    expect(kalshiSidePriceCentsError(1, "no_price")).toBeNull();
    expect(kalshiSidePriceCentsError(99, "yes_price")).toBeNull();
  });

  it("rejects non-integer and out of range", () => {
    expect(kalshiSidePriceCentsError(50.5, "yes_price")).toContain(
      "whole cents",
    );
    expect(kalshiSidePriceCentsError(0, "yes_price")).toContain("1–99");
    expect(kalshiSidePriceCentsError(100, "no_price")).toContain("1–99");
    expect(kalshiSidePriceCentsError(Number.NaN, "yes_price")).toContain(
      "non-finite",
    );
  });
});

describe("parseKalshiOrderDollars", () => {
  it("parses numeric strings and numbers", () => {
    expect(parseKalshiOrderDollars("1.23")).toBe(1.23);
    expect(parseKalshiOrderDollars(0.5)).toBe(0.5);
  });

  it("returns 0 for missing or invalid", () => {
    expect(parseKalshiOrderDollars(undefined)).toBe(0);
    expect(parseKalshiOrderDollars("")).toBe(0);
    expect(parseKalshiOrderDollars("x")).toBe(0);
  });
});

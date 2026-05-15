import { describe, expect, test } from "vitest";
import {
  directionalSpotMomentumPct,
  isKalshi15mCryptoTicker,
  yesRsiExhaustionMaxForTicker,
} from "../utils/rsi-entry";

describe("rsi-entry utils", () => {
  test("isKalshi15mCryptoTicker", () => {
    expect(isKalshi15mCryptoTicker("KXBTC15M-26APR070845-45")).toBe(true);
    expect(isKalshi15mCryptoTicker("KXBTCD-26APR070845")).toBe(false);
  });

  test("yesRsiExhaustionMaxForTicker uses 15m cap for YES on 15m only", () => {
    expect(
      yesRsiExhaustionMaxForTicker("KXETH15M-X", 78, 72),
    ).toBe(72);
    expect(
      yesRsiExhaustionMaxForTicker("KXBTCD-X", 78, 72),
    ).toBe(78);
  });

  test("directionalSpotMomentumPct flips for NO", () => {
    expect(directionalSpotMomentumPct(0.5, "yes")).toBe(0.5);
    expect(directionalSpotMomentumPct(0.5, "no")).toBe(-0.5);
  });
});

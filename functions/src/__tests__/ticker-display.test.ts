import { describe, expect, it } from "vitest";
import {
  formatTickerAssetAbbrev,
  formatTickerShort,
  formatTickerShortPadded,
} from "../utils/ticker-display";

describe("formatTickerShortPadded", () => {
  it("parses 15m crypto ticker to symbol and padded time", () => {
    const t = "KXSOL15M-26APR070845-45-T123";
    expect(formatTickerShortPadded(t)).toBe("SOL 08:45");
  });

  it("returns original when pattern does not match", () => {
    expect(formatTickerShortPadded("KXBTC")).toBe("KXBTC");
  });
});

describe("formatTickerShort", () => {
  it("strips leading zero from hour", () => {
    const t = "KXSOL15M-26APR070845-45-T123";
    expect(formatTickerShort(t)).toBe("SOL 8:45");
  });
});

describe("formatTickerAssetAbbrev", () => {
  it("returns asset letters after KX prefix", () => {
    expect(formatTickerAssetAbbrev("KXETH15M-26APR072030-30")).toBe("ETH");
  });
});

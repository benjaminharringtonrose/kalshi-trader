import { describe, expect, it } from "vitest";
import {
  buildSpotMovePushContent,
  isSpotMoveCooldownActive,
  spotMoveAssetLabel,
  spotMoveMinMovePctForPrefix,
} from "../services/spot-move-push";

describe("spotMoveAssetLabel", () => {
  it("maps known Kalshi prefixes", () => {
    expect(spotMoveAssetLabel("KXBTC")).toBe("BTC");
    expect(spotMoveAssetLabel("KXSOL")).toBe("SOL");
  });

  it("strips KX for unknown prefixes", () => {
    expect(spotMoveAssetLabel("KXFOO")).toBe("FOO");
  });
});

describe("buildSpotMovePushContent", () => {
  it("formats positive and negative moves", () => {
    expect(
      buildSpotMovePushContent({ label: "BTC", movePct: 3.24, windowMinutes: 5 }),
    ).toEqual({
      title: "BTC moved +3.2%",
      body: "5m Coinbase spot move",
    });
    expect(
      buildSpotMovePushContent({ label: "ETH", movePct: -2.05, windowMinutes: 5 }),
    ).toEqual({
      title: "ETH moved -2.0%",
      body: "5m Coinbase spot move",
    });
  });
});

describe("spotMoveMinMovePctForPrefix", () => {
  it("uses per-prefix threshold when set", () => {
    expect(
      spotMoveMinMovePctForPrefix(
        { defaultMinMovePct: 0.3, minMovePctByPrefix: { KXBTC: 1.2 } },
        "KXBTC",
      ),
    ).toBe(1.2);
  });

  it("falls back to default when prefix is missing", () => {
    expect(
      spotMoveMinMovePctForPrefix(
        { defaultMinMovePct: 0.3, minMovePctByPrefix: {} },
        "KXETH",
      ),
    ).toBe(0.3);
  });

  it("supports sub-0.1% thresholds", () => {
    expect(
      spotMoveMinMovePctForPrefix(
        { defaultMinMovePct: 0.3, minMovePctByPrefix: { KXBNB: 0.07 } },
        "KXBNB",
      ),
    ).toBe(0.07);
  });
});

describe("isSpotMoveCooldownActive", () => {
  it("blocks within cooldown window", () => {
    const now = 1_000_000;
    expect(isSpotMoveCooldownActive(now - 60_000, now, 15 * 60_000)).toBe(true);
  });

  it("allows after cooldown", () => {
    const now = 1_000_000;
    expect(isSpotMoveCooldownActive(now - 16 * 60_000, now, 15 * 60_000)).toBe(
      false,
    );
  });
});

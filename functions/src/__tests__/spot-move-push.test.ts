import { describe, expect, it } from "vitest";
import {
  buildSpotMovePushContent,
  isSpotMoveCooldownActive,
  spotMoveAssetLabel,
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

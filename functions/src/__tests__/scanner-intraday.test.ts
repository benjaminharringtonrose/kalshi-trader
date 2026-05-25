import { describe, expect, it, vi } from "vitest";

describe("intradayCryptoEventTickerAllowed", () => {
  it("allows 15M in ticker regardless of crypto15mOnly", async () => {
    vi.resetModules();
    process.env.CRYPTO_15M_ONLY = "true";
    const { intradayCryptoEventTickerAllowed } = await import("../bot/market/scanner");
    expect(intradayCryptoEventTickerAllowed("KXBTC15M-26APR070845-45")).toBe(
      true,
    );
  });

  it("when crypto15mOnly is true, rejects non-15M non-daily list", async () => {
    vi.resetModules();
    process.env.CRYPTO_15M_ONLY = "true";
    const { intradayCryptoEventTickerAllowed } = await import("../bot/market/scanner");
    expect(intradayCryptoEventTickerAllowed("KXBTC-FOO")).toBe(false);
  });
});

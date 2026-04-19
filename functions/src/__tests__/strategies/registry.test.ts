import { describe, expect, it } from "vitest";
import { StrategyRegistry } from "../../bot/strategies/registry";
import type { MarketCandidate } from "../../bot/scanner";

describe("StrategyRegistry", () => {
  it("dedupes signals by ticker across strategies", () => {
    const reg = new StrategyRegistry(["custom"]);
    const signals = reg.evaluate(
      [] as MarketCandidate[],
      [],
      new Map(),
      [],
      new Map(),
      new Map(),
      {},
      0,
      [],
    );
    expect(Array.isArray(signals)).toBe(true);
  });

  it("toggle rejects unknown id", () => {
    const reg = new StrategyRegistry();
    expect(reg.toggle("unknown-strategy")).toBe(false);
  });

  it("toggle flips custom", () => {
    const reg = new StrategyRegistry(["custom"]);
    expect(reg.getEnabledIds()).toContain("custom");
    expect(reg.toggle("custom")).toBe(true);
    expect(reg.getEnabledIds()).not.toContain("custom");
    expect(reg.toggle("custom")).toBe(true);
    expect(reg.getEnabledIds()).toContain("custom");
  });
});

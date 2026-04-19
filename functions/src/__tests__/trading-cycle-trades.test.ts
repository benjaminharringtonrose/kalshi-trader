import { describe, it, expect } from "vitest";
import { computeTradesLowerBoundIso } from "../bot/trading-cycle-trades";

describe("computeTradesLowerBoundIso", () => {
  it("uses UTC midnight when it is earlier than the rolling window start (afternoon)", () => {
    const nowMs = Date.parse("2026-04-18T15:30:00.000Z");
    const iso = computeTradesLowerBoundIso(nowMs, 60 * 60_000, 120_000);
    expect(iso).toBe("2026-04-18T00:00:00.000Z");
  });

  it("uses rolling window when it crosses before UTC midnight (early UTC day)", () => {
    const nowMs = Date.parse("2026-04-18T00:30:00.000Z");
    const iso = computeTradesLowerBoundIso(nowMs, 60 * 60_000, 120_000);
    expect(iso).toBe("2026-04-17T23:30:00.000Z");
  });

  it("uses max(loss streak, cooldown) so a longer cooldown can push the bound before UTC midnight", () => {
    const nowMs = Date.parse("2026-01-15T00:20:00.000Z");
    expect(
      computeTradesLowerBoundIso(nowMs, 10 * 60_000, 5 * 60_000),
    ).toBe("2026-01-15T00:00:00.000Z");
    expect(
      computeTradesLowerBoundIso(nowMs, 5 * 60_000, 30 * 60_000),
    ).toBe("2026-01-14T23:50:00.000Z");
  });
});

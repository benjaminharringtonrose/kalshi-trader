import { describe, expect, it } from "vitest";
import { stripEntryGuardKeysFromGlobalOverrides } from "../types/risk-overrides";

describe("stripEntryGuardKeysFromGlobalOverrides", () => {
  it("removes entry guards and position sizing from global overrides", () => {
    const stripped = stripEntryGuardKeysFromGlobalOverrides({
      maxPositionSize: 50,
      minStrikeDistancePct: 0.2,
      maxSpread: 0.06,
      positionSizingMode: "trend_spread",
      positionSizingTrendWeight: 0.7,
      positionSizingSpreadRef: 0.1,
    });
    expect(stripped).toEqual({ maxPositionSize: 50 });
  });
});

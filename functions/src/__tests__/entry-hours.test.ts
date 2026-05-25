import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import {
  applyRiskOverrides,
  resetConfigCacheForTests,
} from "../config";
import { currentEtHour, isEntryHourBlockedNow } from "../bot/policy/entry-hours";

describe("entry-hours", () => {
  beforeEach(() => {
    resetConfigCacheForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("currentEtHour matches America/New_York wall hour for a fixed UTC instant", () => {
    // 2026-01-15 22:30 UTC = 17:30 US/Eastern (EST, UTC-5) → hour 17
    const h = currentEtHour(Date.UTC(2026, 0, 15, 22, 30, 0));
    expect(h).toBe(17);
  });

  it("blocked when current ET hour is disabled and strict mode is off", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 0, 15, 22, 30, 0)));
    applyRiskOverrides({
      disabledEntryHoursEt: [17],
      entryHoursStrictModeEnabled: false,
    });
    const { blocked, hourEt } = isEntryHourBlockedNow(Date.now());
    expect(hourEt).toBe(17);
    expect(blocked).toBe(true);
  });

  it("not blocked when strict mode is on at a disabled hour", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 0, 15, 22, 30, 0)));
    applyRiskOverrides({
      disabledEntryHoursEt: [17],
      entryHoursStrictModeEnabled: true,
    });
    expect(isEntryHourBlockedNow(Date.now()).blocked).toBe(false);
  });

  it("not blocked when current ET hour is not in disabled list", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 0, 15, 22, 30, 0)));
    applyRiskOverrides({
      disabledEntryHoursEt: [10],
      entryHoursStrictModeEnabled: false,
    });
    expect(isEntryHourBlockedNow(Date.now()).blocked).toBe(false);
  });
});

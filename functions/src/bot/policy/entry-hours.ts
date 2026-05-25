import { config } from "../../config";

const ET_HOUR_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  hourCycle: "h23",
});

export function currentEtHour(nowMs: number): number | null {
  const parts = ET_HOUR_FMT.formatToParts(new Date(nowMs));
  const raw = parts.find((p) => p.type === "hour")?.value;
  const h = raw !== undefined ? Number(raw) : NaN;
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : null;
}

/**
 * Same rule as `resume`: blocked when current ET hour is in `disabledEntryHoursEt`
 * and strict entry-hours mode is off (strict mode uses in-strategy gates instead).
 */
export function isEntryHourBlockedNow(nowMs: number): {
  blocked: boolean;
  hourEt: number | null;
} {
  const hourEt = currentEtHour(nowMs);
  const toggledHour =
    hourEt !== null && config.signal.disabledEntryHoursEt.includes(hourEt);
  const strictHoursActive =
    toggledHour && config.signal.entryHoursStrictModeEnabled;
  return { blocked: toggledHour && !strictHoursActive, hourEt };
}

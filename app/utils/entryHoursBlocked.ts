import type { RuntimeConfig } from "./types";

/**
 * Same predicate as backend `resume` / entry-hours idle: current Eastern hour is in
 * `disabledEntryHoursEt` and strict entry-hours mode is off.
 */
export function isEntryHourHardBlockedNow(
  cfg: RuntimeConfig | null,
  nowMs: number = Date.now(),
): boolean {
  const hours = cfg?.disabledEntryHoursEt;
  if (!cfg || !hours?.length) return false;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(new Date(nowMs));
  const raw = parts.find((p) => p.type === "hour")?.value;
  const h = raw !== undefined ? Number(raw) : NaN;
  const hourEt =
    Number.isInteger(h) && h >= 0 && h <= 23 ? h : null;
  if (hourEt === null) return false;
  const toggledHour = hours.includes(hourEt);
  const strictHoursActive =
    toggledHour && (cfg.entryHoursStrictModeEnabled ?? false);
  return toggledHour && !strictHoursActive;
}

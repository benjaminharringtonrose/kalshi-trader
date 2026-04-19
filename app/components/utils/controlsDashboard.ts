export const MAX_LOSS_STREAK_AUTO_RESUME_HOURS = 12;

export function clampLossStreakAutoResumeHours(n: number | undefined): number {
  return Math.min(
    MAX_LOSS_STREAK_AUTO_RESUME_HOURS,
    Math.max(0, n ?? 0),
  );
}

export function normalizeEntryHoursEt(hours: number[] | undefined): number[] {
  if (!hours) return [];
  return [...new Set(hours)]
    .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23)
    .sort((a, b) => a - b);
}

export function entryHoursEqual(
  a: number[] | undefined,
  b: number[] | undefined,
): boolean {
  const na = normalizeEntryHoursEt(a);
  const nb = normalizeEntryHoursEt(b);
  if (na.length !== nb.length) return false;
  return na.every((v, i) => v === nb[i]);
}

export function formatEtHourLabel(hour24: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const ampm = h < 12 ? "AM" : "PM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `ET ${hour12} ${ampm}`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function snapToStep(v: number, step: number, min: number): number {
  return Math.round((v - min) / step) * step + min;
}

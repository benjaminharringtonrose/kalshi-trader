import {
  ENTRY_DATE_SHORT_MONTHS,
  ENTRY_DATE_SHORT_WEEKDAYS,
} from "./constants";

export const fmtMoney = (n: number) => {
  const sign = n >= 0 ? "+" : "";
  return `${sign}$${Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export const fmtCurrency = (n: number) =>
  `$${Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const fmtPct = (n: number) => `${(n * 100).toFixed(1)}%`;

export const fmtDateTime = (dateText: string) => {
  const date = new Date(dateText);
  if (!Number.isFinite(date.getTime())) return dateText;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

/** ISO timestamps in analysis copy (entry windows use Eastern civil time). */
export const fmtAnalysisTimestampEt = (iso: string) => {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

/**
 * Buckets are `YYYY-MM-DD` civil entry dates (ET). Show as e.g. `Wed, Apr 9, 2026`.
 */
export const formatEntryDateEtDisplay = (bucket: string): string => {
  if (bucket === "unknown") return "Unknown";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bucket.trim());
  if (!m) return bucket;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (
    !Number.isInteger(y) ||
    !Number.isInteger(mo) ||
    mo < 1 ||
    mo > 12 ||
    !Number.isInteger(d) ||
    d < 1 ||
    d > 31
  ) {
    return bucket;
  }
  const utc = Date.UTC(y, mo - 1, d);
  const date = new Date(utc);
  if (!Number.isFinite(date.getTime())) return bucket;
  const wd = ENTRY_DATE_SHORT_WEEKDAYS[date.getUTCDay()];
  const mon = ENTRY_DATE_SHORT_MONTHS[mo - 1];
  if (!wd || !mon) return bucket;
  return `${wd}, ${mon} ${d}, ${y}`;
};

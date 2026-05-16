import type { DayOfWeekSort, EntryDateSort } from "./types";

/** Matches backend defaults when runtime config is unavailable. */
export const DEFAULT_AI_LOWER_BOUND = 0.45;
export const DEFAULT_AI_UPPER_BOUND = 0.95;
export const DEFAULT_AI_DECISION_THRESHOLD = 0.68;

export const ENTRY_DATE_SHORT_WEEKDAYS = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export const ENTRY_DATE_SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const ENTRY_DATE_SORT_OPTIONS: {
  key: EntryDateSort;
  label: string;
}[] = [
  { key: "date", label: "Date" },
  { key: "trades", label: "Trades" },
  { key: "pnl", label: "P&L" },
  { key: "winRate", label: "Win %" },
];

export const ASSET_PREFIX_SORT_OPTIONS: {
  key: EntryDateSort;
  label: string;
}[] = [
  { key: "date", label: "Prefix" },
  { key: "trades", label: "Trades" },
  { key: "pnl", label: "P&L" },
  { key: "winRate", label: "Win %" },
];

/** Matches `cli-trade-analysis` DAY_OF_WEEK_ORDER_ET (Monday → Sunday). */
export const DAY_OF_WEEK_ORDER_ET = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const DAY_OF_WEEK_SORT_OPTIONS: {
  key: DayOfWeekSort;
  label: string;
}[] = [
  { key: "day", label: "Day" },
  { key: "trades", label: "Trades" },
  { key: "pnl", label: "P&L" },
  { key: "winRate", label: "Win %" },
];

export const AI_PRED_WIN_PROB_BUCKETS: {
  min: number;
  max: number;
  label: string;
}[] = [
  { min: 0.5, max: 0.6, label: "0.50-0.59" },
  { min: 0.6, max: 0.7, label: "0.60-0.69" },
  { min: 0.7, max: 0.8, label: "0.70-0.79" },
  { min: 0.8, max: 0.9, label: "0.80-0.89" },
  { min: 0.9, max: 1.01, label: "0.90-1.00" },
];

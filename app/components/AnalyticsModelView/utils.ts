import type { BucketRow, CliPrintModel } from "@kalshi/cli-trade-analysis";
import type { TradeRecord } from "../../lib/types";
import { DAY_OF_WEEK_ORDER_ET } from "./constants";
import type {
  DayOfWeekSort,
  EntryDateSort,
  ReportOrderSort,
} from "./types";

export const aiWouldTakeTrade = (
  t: TradeRecord,
  lowerBound: number,
  upperBound: number,
  threshold: number,
): boolean => {
  if (t.aiPredLabel === "win") return true;
  if (t.aiPredLabel === "loss") return false;
  const p = t.aiPredWinProb ?? 0;
  const inRange = p >= lowerBound && p <= upperBound;
  if (!inRange) return true;
  return p >= threshold;
};

/** Counterfactual P&L: realized P&L only when model would have taken trade; otherwise 0. */
export const trustSuggestionPnl = (
  rows: TradeRecord[],
  lowerBound: number,
  upperBound: number,
  threshold: number,
): number =>
  rows.reduce((sum, t) => {
    const pnl = t.pnl ?? 0;
    return sum + (aiWouldTakeTrade(t, lowerBound, upperBound, threshold) ? pnl : 0);
  }, 0);

export const sortedBucketRows = (
  rows: BucketRow[],
  sort: ReportOrderSort,
): BucketRow[] => {
  if (sort === "report") return rows;
  const copy = [...rows];
  if (sort === "trades") copy.sort((a, b) => b.count - a.count);
  else if (sort === "pnl") copy.sort((a, b) => b.totalPnl - a.totalPnl);
  else copy.sort((a, b) => b.winRate - a.winRate);
  return copy;
};

export const bucketSortOptions = (orderChipLabel: string) =>
  [
    { key: "report" as const, label: orderChipLabel },
    { key: "trades" as const, label: "Trades" },
    { key: "pnl" as const, label: "P&L" },
    { key: "winRate" as const, label: "Win %" },
  ];

export const assetPrefixStatsToBucketRows = (
  rows: CliPrintModel["byAssetPrefix"],
): BucketRow[] =>
  rows.map((a) => ({
    bucket: a.prefix,
    count: a.count,
    wins: Math.round(a.winRate * a.count),
    winRate: a.winRate,
    totalPnl: a.totalPnl,
    avgPnl: a.count > 0 ? a.totalPnl / a.count : 0,
    avgEdgePct: 0,
  }));

export const sortedEntryDateRows = (
  rows: BucketRow[],
  sort: EntryDateSort,
): BucketRow[] => {
  if (sort === "date") {
    return [...rows].sort((a, b) => a.bucket.localeCompare(b.bucket));
  }
  return sortedBucketRows(rows, sort);
};

export const dayOfWeekOrderIndex = (bucket: string): number => {
  const i = (DAY_OF_WEEK_ORDER_ET as readonly string[]).indexOf(bucket);
  return i >= 0 ? i : 999;
};

export const sortedDayOfWeekRows = (
  rows: BucketRow[],
  sort: DayOfWeekSort,
): BucketRow[] => {
  if (sort === "day") {
    return [...rows].sort(
      (a, b) => dayOfWeekOrderIndex(a.bucket) - dayOfWeekOrderIndex(b.bucket),
    );
  }
  return sortedBucketRows(rows, sort);
};

export const filterUnknownBucketRows = (rows: BucketRow[]) =>
  rows.filter((r) => {
    const b = r.bucket.trim().toLowerCase();
    return b !== "unknown" && b !== "unkown";
  });

/** Suppress coarse legacy time-to-close buckets (finer hourly buckets retained). */
export const filterRenderableTimeToCloseBuckets = (
  rows: BucketRow[],
): BucketRow[] =>
  rows.filter((r) => {
    const b = r.bucket.trim().toLowerCase();
    return (
      b !== "unknown" &&
      b !== "unkown" &&
      r.bucket !== "15–30m" &&
      r.bucket !== "30–60m" &&
      r.bucket !== "60m+"
    );
  });

export const tradeLegLabel = (t: TradeRecord): "YES" | "NO" | "BOTH" => {
  const hasYes = (t.yesContracts ?? 0) > 0;
  const hasNo = (t.noContracts ?? 0) > 0;
  if (hasYes && hasNo) return "BOTH";
  return hasYes ? "YES" : "NO";
};

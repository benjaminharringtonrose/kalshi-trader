import type {
  BucketRow,
  CliPrintModel,
  RankedEntryHourRow,
  Settled,
  TradeHighlight,
  TradeRecord,
} from "./types";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ASSET_PREFIX_ROLLING_DAYS = 14;

const ET_PARTS_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hourCycle: "h23",
});

const ET_WEEKDAY_LONG_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "long",
});

const EDGE_ORDER = [
  "[0, 5)%",
  "[5, 10)%",
  "[10, 15)%",
  "[15, 20)%",
  "[20+,)%",
];
const PRICE_ORDER = [
  "[0, 0.55)",
  "[0.55, 0.65)",
  "[0.65, 0.75)",
  "[0.75, 0.82)",
  "[0.82, 0.88)",
  "[0.88, 0.95)",
  "[0.95, 1]",
];
const TTC_ORDER = [
  "<3m",
  "3–7m",
  "7–15m",
  "15–30m",
  "30–60m",
  "60m+",
  "unknown",
];
const HOUR_ORDER = [
  "ET 12 AM–5 AM",
  "ET 6 AM–11 AM",
  "ET 12 PM–5 PM",
  "ET 6 PM–11 PM",
  "unknown",
];
const HOUR_OF_DAY_ORDER = [
  "ET 12 AM",
  "ET 1 AM",
  "ET 2 AM",
  "ET 3 AM",
  "ET 4 AM",
  "ET 5 AM",
  "ET 6 AM",
  "ET 7 AM",
  "ET 8 AM",
  "ET 9 AM",
  "ET 10 AM",
  "ET 11 AM",
  "ET 12 PM",
  "ET 1 PM",
  "ET 2 PM",
  "ET 3 PM",
  "ET 4 PM",
  "ET 5 PM",
  "ET 6 PM",
  "ET 7 PM",
  "ET 8 PM",
  "ET 9 PM",
  "ET 10 PM",
  "ET 11 PM",
];
const DAY_OF_WEEK_ORDER_ET = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
  "unknown",
];

export function effectiveEntryPrice(t: TradeRecord): number | null {
  if (t.yesContracts > 0 && t.noContracts === 0) return t.yesPrice;
  if (t.noContracts > 0 && t.yesContracts === 0) return t.noPrice;
  if (t.yesContracts > 0 && t.noContracts > 0) {
    const y = t.yesContracts * t.yesPrice;
    const n = t.noContracts * t.noPrice;
    return (y + n) / (t.yesContracts + t.noContracts);
  }
  return null;
}

function assetPrefix(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  const stripped = first.replace(/\d+[Mm]$/, "");
  return stripped || first;
}

function minutesToClose(t: TradeRecord): number | null {
  if (!t.marketCloseAt || !t.createdAt) return null;
  const closeMs = new Date(t.marketCloseAt).getTime();
  const openMs = new Date(t.createdAt).getTime();
  if (!Number.isFinite(closeMs) || !Number.isFinite(openMs)) return null;
  return (closeMs - openMs) / 60_000;
}

function hourEt(iso: string): number | null {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  const parts = ET_PARTS_FMT.formatToParts(new Date(ms));
  const hourPart = parts.find((p) => p.type === "hour")?.value;
  const h = hourPart ? Number(hourPart) : NaN;
  return Number.isFinite(h) ? h : null;
}

function hour12AmPm(hour24: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const ampm = h < 12 ? "AM" : "PM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12} ${ampm}`;
}

function hourOfDayEtLabel(iso: string): string {
  const h = hourEt(iso);
  if (h === null || h < 0) return "unknown";
  return `ET ${hour12AmPm(h)}`;
}

function entryDateEt(iso: string): string {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "unknown";
  const parts = ET_PARTS_FMT.formatToParts(new Date(ms));
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (!year || !month || !day) return "unknown";
  return `${year}-${month}-${day}`;
}

function dayOfWeekEtLabel(iso: string): string {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "unknown";
  return ET_WEEKDAY_LONG_FMT.format(new Date(ms));
}

function edgeBucket(edge: number): string {
  if (edge < 5) return "[0, 5)%";
  if (edge < 10) return "[5, 10)%";
  if (edge < 15) return "[10, 15)%";
  if (edge < 20) return "[15, 20)%";
  return "[20+,)%";
}

function priceBucket(p: number): string {
  if (p < 0.55) return "[0, 0.55)";
  if (p < 0.65) return "[0.55, 0.65)";
  if (p < 0.75) return "[0.65, 0.75)";
  if (p < 0.82) return "[0.75, 0.82)";
  if (p < 0.88) return "[0.82, 0.88)";
  if (p < 0.95) return "[0.88, 0.95)";
  return "[0.95, 1]";
}

function ttcBucket(min: number | null): string {
  if (min === null || !Number.isFinite(min)) return "unknown";
  if (min < 3) return "<3m";
  if (min < 7) return "3–7m";
  if (min < 15) return "7–15m";
  if (min < 30) return "15–30m";
  if (min < 60) return "30–60m";
  return "60m+";
}

function hourBlockEt(h: number | null): string {
  if (h === null || h < 0) return "unknown";
  if (h < 6) return "ET 12 AM–5 AM";
  if (h < 12) return "ET 6 AM–11 AM";
  if (h < 18) return "ET 12 PM–5 PM";
  return "ET 6 PM–11 PM";
}

function rowFromList(bucket: string, list: Settled[]): BucketRow {
  const n = list.length;
  if (n === 0) {
    return {
      bucket,
      count: 0,
      wins: 0,
      winRate: 0,
      totalPnl: 0,
      avgPnl: 0,
      avgEdgePct: 0,
    };
  }
  const wins = list.filter((t) => t.pnl > 0).length;
  const totalPnl = list.reduce((a, t) => a + t.pnl, 0);
  return {
    bucket,
    count: n,
    wins,
    winRate: wins / n,
    totalPnl,
    avgPnl: totalPnl / n,
    avgEdgePct: list.reduce((a, t) => a + t.edgePct, 0) / n,
  };
}

function bucketBy<T extends string>(
  list: Settled[],
  keyFn: (t: Settled) => T,
): Map<T, Settled[]> {
  const m = new Map<T, Settled[]>();
  for (const t of list) {
    const k = keyFn(t);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(t);
  }
  return m;
}

function settledWithEntrySinceMs(
  settled: Settled[],
  asOfMs: number,
  lookbackMs: number,
): Settled[] {
  const cutoff = asOfMs - lookbackMs;
  return settled.filter((t) => {
    const ms = new Date(t.createdAt).getTime();
    return Number.isFinite(ms) && ms >= cutoff;
  });
}

function assetPrefixStatsRows(settledSubset: Settled[]): Array<{
  prefix: string;
  count: number;
  winRate: number;
  totalPnl: number;
}> {
  const m = bucketBy(settledSubset, (t) => assetPrefix(t.ticker));
  return [...m.entries()]
    .filter(([, arr]) => arr.length > 0)
    .map(([prefix, arr]) => ({
      prefix,
      count: arr.length,
      winRate: arr.filter((t) => t.pnl > 0).length / arr.length,
      totalPnl: arr.reduce((a, t) => a + t.pnl, 0),
    }))
    .sort((a, b) => b.totalPnl - a.totalPnl);
}

function edgeHighLowNote(edgeMap: Map<string, Settled[]>): string | null {
  const hiKeys = ["[15, 20)%", "[20+,)%"] as const;
  const loKeys = ["[0, 5)%", "[5, 10)%"] as const;
  let hiPnl = 0;
  let hiN = 0;
  let loPnl = 0;
  let loN = 0;
  for (const k of hiKeys) {
    const arr = edgeMap.get(k);
    if (arr) {
      hiN += arr.length;
      hiPnl += arr.reduce((a, t) => a + t.pnl, 0);
    }
  }
  for (const k of loKeys) {
    const arr = edgeMap.get(k);
    if (arr) {
      loN += arr.length;
      loPnl += arr.reduce((a, t) => a + t.pnl, 0);
    }
  }
  if (hiN >= 5 && loN >= 5 && hiPnl < loPnl) {
    return "High edge buckets (15%+) underperform low buckets (0–10%) on total P&L — reported edge may not predict settlement.";
  }
  return null;
}

function toHighlight(t: Settled): TradeHighlight {
  return {
    id: t.id,
    ticker: t.ticker,
    pnl: t.pnl,
    edgePct: t.edgePct,
    totalFees: t.totalFees,
    effectiveEntryPrice: effectiveEntryPrice(t),
  };
}

export function rankEntryHourOfDayRows(
  rows: BucketRow[],
  settledCount: number,
  sortBy: "count" | "totalPnl",
): RankedEntryHourRow[] {
  const data = rows.filter((r) => r.count > 0);
  const sorted = [...data].sort((a, b) => {
    if (sortBy === "count") {
      if (b.count !== a.count) return b.count - a.count;
      return b.totalPnl - a.totalPnl;
    }
    if (b.totalPnl !== a.totalPnl) return b.totalPnl - a.totalPnl;
    return b.count - a.count;
  });
  return sorted.map((r, i) => ({
    ...r,
    rank: i + 1,
    pctOfSettled: settledCount > 0 ? (r.count / settledCount) * 100 : 0,
  }));
}

export function rankBucketsByTradeCount(
  rows: BucketRow[],
  settledCount: number,
  direction: "mostFirst" | "leastFirst",
): RankedEntryHourRow[] {
  const data = rows.filter((r) => r.count > 0);
  const sorted = [...data].sort((a, b) => {
    if (direction === "mostFirst") {
      if (b.count !== a.count) return b.count - a.count;
      return b.totalPnl - a.totalPnl;
    }
    if (a.count !== b.count) return a.count - b.count;
    return a.totalPnl - b.totalPnl;
  });
  return sorted.map((r, i) => ({
    ...r,
    rank: i + 1,
    pctOfSettled: settledCount > 0 ? (r.count / settledCount) * 100 : 0,
  }));
}

export interface BuildCliPrintModelOptions {
  projectId: string;
  outputPath: string;
  /** Anchor for rolling 14d window and `generatedAt`. Defaults to `Date.now()`. */
  reportAsOfMs?: number;
}

export function buildCliPrintModel(
  trades: TradeRecord[],
  opts: BuildCliPrintModelOptions,
): CliPrintModel {
  const reportAsOfMs = opts.reportAsOfMs ?? Date.now();
  const lookback14Ms = ASSET_PREFIX_ROLLING_DAYS * MS_PER_DAY;

  const byStatus: Record<string, number> = {};
  for (const t of trades) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  }

  const settled = trades.filter(
    (t): t is Settled => t.status === "settled" && t.pnl !== null,
  );

  const edgeMap = bucketBy(settled, (t) => edgeBucket(t.edgePct));
  const byReportedEdgePct = EDGE_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => edgeBucket(t.edgePct) === b),
    ),
  );

  const entryRows: BucketRow[] = PRICE_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => {
        const p = effectiveEntryPrice(t);
        return p !== null && priceBucket(p) === b;
      }),
    ),
  );
  const noEntry = settled.filter((t) => effectiveEntryPrice(t) === null);
  if (noEntry.length) entryRows.push(rowFromList("no entry price", noEntry));

  const byTimeToCloseAtEntry = TTC_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => ttcBucket(minutesToClose(t)) === b),
    ),
  );
  const byEntryHourEt = HOUR_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => hourBlockEt(hourEt(t.createdAt)) === b),
    ),
  );
  const byEntryHourOfDayEt = HOUR_OF_DAY_ORDER.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => hourOfDayEtLabel(t.createdAt) === b),
    ),
  );
  const byEntryDayOfWeekEt = DAY_OF_WEEK_ORDER_ET.map((b) =>
    rowFromList(
      b,
      settled.filter((t) => dayOfWeekEtLabel(t.createdAt) === b),
    ),
  );
  const byEntryDateEt = [
    ...bucketBy(settled, (t) => entryDateEt(t.createdAt)).entries(),
  ]
    .sort((a, b) => {
      if (a[0] === "unknown" && b[0] !== "unknown") return 1;
      if (b[0] === "unknown" && a[0] !== "unknown") return -1;
      return a[0].localeCompare(b[0]);
    })
    .map(([d, arr]) => rowFromList(d, arr));

  let settledBlock: CliPrintModel["settled"] = null;
  if (settled.length > 0) {
    const pnls = settled.map((t) => t.pnl);
    const wins = pnls.filter((p) => p > 0);
    const losses = pnls.filter((p) => p < 0);
    const breakeven = pnls.filter((p) => p === 0);
    const totalPnl = pnls.reduce((a, b) => a + b, 0);
    const totalFees = settled.reduce((a, t) => a + t.totalFees, 0);
    const totalCost = settled.reduce((a, t) => a + t.totalCost, 0);
    const totalMaxWinPnl = Math.round(
      settled.reduce((a, t) => {
        // Same held-side notion as blotter preview/executor: YES leg if present, else NO.
        const contracts = t.yesContracts > 0 ? t.yesContracts : t.noContracts;
        return a + (contracts * 1.0 - t.totalCost);
      }, 0) * 100,
    ) / 100;
    const winEdges = settled.filter((t) => t.pnl > 0).map((t) => t.edgePct);
    const lossEdges = settled.filter((t) => t.pnl < 0).map((t) => t.edgePct);
    const sortedByPnl = [...settled].sort((a, b) => a.pnl - b.pnl);

    settledBlock = {
      count: settled.length,
      wins: wins.length,
      losses: losses.length,
      flat: breakeven.length,
      winRate: wins.length / settled.length,
      totalPnl,
      avgPnl: totalPnl / settled.length,
      totalFees,
      totalCost,
      totalMaxWinPnl,
      feeToCostRatio: totalCost > 0 ? totalFees / totalCost : 0,
      avgEdgePct: settled.reduce((a, t) => a + t.edgePct, 0) / settled.length,
      avgWin: wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length : 0,
      avgLoss: losses.length
        ? losses.reduce((a, b) => a + b, 0) / losses.length
        : 0,
      avgEdgeWinners: winEdges.length
        ? winEdges.reduce((a, b) => a + b, 0) / winEdges.length
        : null,
      avgEdgeLosers: lossEdges.length
        ? lossEdges.reduce((a, b) => a + b, 0) / lossEdges.length
        : null,
      worst5: sortedByPnl.slice(0, 5).map(toHighlight),
      best5: sortedByPnl.slice(-5).reverse().map(toHighlight),
    };
  }

  const settledLast14DaysEntry = settledWithEntrySinceMs(
    settled,
    reportAsOfMs,
    lookback14Ms,
  );
  const byAssetPrefix = assetPrefixStatsRows(settled);
  const byAssetPrefixLast14Days = assetPrefixStatsRows(settledLast14DaysEntry);
  const assetPrefixLast14DaysMeta = {
    entryCreatedAtGte: new Date(reportAsOfMs - lookback14Ms).toISOString(),
    asOf: new Date(reportAsOfMs).toISOString(),
    settledTradesInWindow: settledLast14DaysEntry.length,
  };

  const entryHourOfDayEtRankings =
    settled.length > 0
      ? {
          byTradeCount: rankEntryHourOfDayRows(
            byEntryHourOfDayEt,
            settled.length,
            "count",
          ),
          byTotalPnlDesc: rankEntryHourOfDayRows(
            byEntryHourOfDayEt,
            settled.length,
            "totalPnl",
          ),
        }
      : null;

  const entryDayOfWeekEtRankings =
    settled.length > 0
      ? {
          mostTradesFirst: rankBucketsByTradeCount(
            byEntryDayOfWeekEt,
            settled.length,
            "mostFirst",
          ),
          leastTradesFirst: rankBucketsByTradeCount(
            byEntryDayOfWeekEt,
            settled.length,
            "leastFirst",
          ),
        }
      : null;

  return {
    generatedAt: new Date(reportAsOfMs).toISOString(),
    projectId: opts.projectId,
    outputPath: opts.outputPath,
    summary: {
      totalDocuments: trades.length,
      byStatus,
    },
    settled: settledBlock,
    buckets: {
      byReportedEdgePct,
      byEffectiveEntryPrice: entryRows,
      byTimeToCloseAtEntry,
      byEntryHourEt,
      byEntryHourOfDayEt,
      byEntryDayOfWeekEt,
      byEntryDateEt,
    },
    entryHourOfDayEtRankings,
    entryDayOfWeekEtRankings,
    edgeHighLowNote: settled.length ? edgeHighLowNote(edgeMap) : null,
    byAssetPrefix,
    byAssetPrefixLast14Days,
    assetPrefixLast14DaysMeta,
  };
}

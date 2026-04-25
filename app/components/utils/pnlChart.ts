import type { TradeRecord } from "../../lib/types";

export interface PnlChartDataPoint {
  time: string;
  epochMs: number;
  cumulativePnl: number;
}

const MS_PER_DAY = 86_400_000;

function isoHmsFromEpoch(epochMs: number): string {
  const d = new Date(epochMs);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toISOString().slice(11, 19) + "Z";
}

/**
 * Cumulative settled P&L for trades with `settledAt` in [windowStartMs, windowEndMs],
 * rebased so P&L is 0 at the left edge of the window (rolling window, not calendar day).
 */
export function buildRollingWindowPnlSeries(
  trades: TradeRecord[],
  isPaper: boolean,
  windowStartMs: number,
  windowEndMs: number,
): PnlChartDataPoint[] {
  const settled = trades
    .filter(
      (t) =>
        t.status === "settled" &&
        t.pnl !== null &&
        t.settledAt &&
        (t.paperTrade === undefined || t.paperTrade === isPaper),
    )
    .map((t) => ({ trade: t, epoch: new Date(t.settledAt!).getTime() }))
    .filter(
      ({ epoch }) =>
        epoch >= windowStartMs &&
        epoch <= windowEndMs &&
        Number.isFinite(epoch),
    )
    .sort((a, b) => a.epoch - b.epoch)
    .map(({ trade }) => trade);

  const startLabel = isoHmsFromEpoch(windowStartMs);
  const endLabel = isoHmsFromEpoch(windowEndMs);

  if (settled.length === 0) {
    return [
      {
        time: startLabel,
        epochMs: windowStartMs,
        cumulativePnl: 0,
      },
      {
        time: endLabel,
        epochMs: windowEndMs,
        cumulativePnl: 0,
      },
    ];
  }

  const points: PnlChartDataPoint[] = [
    {
      time: startLabel,
      epochMs: windowStartMs - 1000,
      cumulativePnl: 0,
    },
  ];
  let cumulative = 0;
  for (const t of settled) {
    cumulative += t.pnl!;
    const iso = t.settledAt!;
    const epoch = new Date(iso).getTime();
    const utcHms =
      iso.length >= 19
        ? iso.slice(11, 19)
        : new Date(iso).toISOString().slice(11, 19);
    points.push({
      time: `${utcHms}Z`,
      epochMs: epoch,
      cumulativePnl: Math.round(cumulative * 100) / 100,
    });
  }
  const last = points[points.length - 1]!;
  if (last.epochMs < windowEndMs) {
    points.push({
      time: endLabel,
      epochMs: windowEndMs,
      cumulativePnl: last.cumulativePnl,
    });
  }
  return points;
}

/**
 * Rolling last 24h of settled P&L ending at `nowMs` (not UTC calendar midnight).
 * Kept name for callers; use {@link buildRollingWindowPnlSeries} for arbitrary spans.
 */
export function buildTodayPnlSeries(
  trades: TradeRecord[],
  isPaper: boolean,
  nowMs: number = Date.now(),
): PnlChartDataPoint[] {
  return buildRollingWindowPnlSeries(
    trades,
    isPaper,
    nowMs - MS_PER_DAY,
    nowMs,
  );
}

/** Cumulative settled P&L across all time, sorted by settlement (ALL range). */
export function buildAllTimePnlSeries(
  trades: TradeRecord[],
  isPaper: boolean,
): PnlChartDataPoint[] {
  const settled = trades
    .filter(
      (t) =>
        t.status === "settled" &&
        t.pnl !== null &&
        t.settledAt &&
        (t.paperTrade === undefined || t.paperTrade === isPaper),
    )
    .sort(
      (a, b) =>
        new Date(a.settledAt!).getTime() - new Date(b.settledAt!).getTime(),
    );

  return cumulativeSeriesFromSettled(settled);
}

export function cumulativeSeriesFromSettled(
  settled: TradeRecord[],
): PnlChartDataPoint[] {
  if (settled.length === 0) return [];

  const firstIso = settled[0]!.settledAt!;
  const firstEpoch = new Date(firstIso).getTime();
  const firstHms =
    firstIso.length >= 19
      ? firstIso.slice(11, 19)
      : new Date(firstIso).toISOString().slice(11, 19);

  const points: PnlChartDataPoint[] = [
    { time: `${firstHms}Z`, epochMs: firstEpoch - 1000, cumulativePnl: 0 },
  ];
  let cumulative = 0;
  for (const t of settled) {
    cumulative += t.pnl!;
    const iso = t.settledAt!;
    const epoch = new Date(iso).getTime();
    const utcHms =
      iso.length >= 19
        ? iso.slice(11, 19)
        : new Date(iso).toISOString().slice(11, 19);
    points.push({
      time: `${utcHms}Z`,
      epochMs: epoch,
      cumulativePnl: Math.round(cumulative * 100) / 100,
    });
  }
  return points;
}

export function sumAllTimeSettledPnl(
  trades: TradeRecord[],
  isPaper: boolean,
): number {
  let s = 0;
  for (const t of trades) {
    if (
      t.status === "settled" &&
      t.pnl !== null &&
      (t.paperTrade === undefined || t.paperTrade === isPaper)
    )
      s += t.pnl;
  }
  return Math.round(s * 100) / 100;
}

export function niceStep(range: number, targetTicks: number): number {
  if (range <= 0) return 1;
  const rough = range / targetTicks;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const residual = rough / mag;
  let nice: number;
  if (residual <= 1.5) nice = 1;
  else if (residual <= 3) nice = 2;
  else if (residual <= 7) nice = 5;
  else nice = 10;
  return nice * mag;
}

export function formatEpochLocal(epochMs: number): string {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Date + time for the scrubber row (axis labels stay time-only). */
export function formatEpochPointerLabel(epochMs: number): string {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return "";
  const datePart = d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timePart = d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return `${datePart} ${timePart}`;
}

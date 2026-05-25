import type { TradeRecord } from "../../utils/types";
import { tradeMatchesPaperMode } from "../../utils/paperTrading";
import { CHART_HEIGHT, LABEL_COLOR, MS_DAY } from "./constants";
import { formatEpochLocal, niceStep } from "./formatting";
import type { GiftedLineChartConfig, PnlChartDataPoint } from "./types";

const ET_TZ = "America/New_York";
const etYmdFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: ET_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Epoch ms for the most recent midnight in Eastern Time.
 * Binary-searches for the UTC instant where the ET date flips to `today`.
 */
export function midnightEtMs(nowMs: number = Date.now()): number {
  const todayYmd = etYmdFmt.format(new Date(nowMs));
  let lo = nowMs - 24 * 60 * 60 * 1000;
  let hi = nowMs;
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (etYmdFmt.format(new Date(mid)) === todayYmd) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return hi;
}

export {
  niceStep,
  formatEpochLocal,
  formatEpochPointerLabel,
} from "./formatting";

const isoHmsFromEpoch = (epochMs: number): string => {
  const d = new Date(epochMs);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toISOString().slice(11, 19) + "Z";
};

/**
 * Cumulative settled P&L for trades with `settledAt` in [windowStartMs, windowEndMs],
 * rebased so P&L is 0 at the left edge of the window (rolling window, not calendar day).
 */
export const buildRollingWindowPnlSeries = (
  trades: TradeRecord[],
  isPaper: boolean,
  windowStartMs: number,
  windowEndMs: number,
): PnlChartDataPoint[] => {
  const settled = trades
    .filter(
      (t) =>
        t.status === "settled" &&
        t.pnl !== null &&
        t.settledAt &&
        tradeMatchesPaperMode(t, isPaper),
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
};

/**
 * Rolling last 24h of settled P&L ending at `nowMs` (not UTC calendar midnight).
 */
export const buildTodayPnlSeries = (
  trades: TradeRecord[],
  isPaper: boolean,
  nowMs: number = Date.now(),
): PnlChartDataPoint[] =>
  buildRollingWindowPnlSeries(trades, isPaper, nowMs - MS_DAY, nowMs);

/** Cumulative settled P&L across all time, sorted by settlement (ALL range). */
export const buildAllTimePnlSeries = (
  trades: TradeRecord[],
  isPaper: boolean,
): PnlChartDataPoint[] => {
  const settled = trades
    .filter(
      (t) =>
        t.status === "settled" &&
        t.pnl !== null &&
        t.settledAt &&
        tradeMatchesPaperMode(t, isPaper),
    )
    .sort(
      (a, b) =>
        new Date(a.settledAt!).getTime() - new Date(b.settledAt!).getTime(),
    );

  return cumulativeSeriesFromSettled(settled);
};

export const cumulativeSeriesFromSettled = (
  settled: TradeRecord[],
): PnlChartDataPoint[] => {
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
};

export const sumAllTimeSettledPnl = (
  trades: TradeRecord[],
  isPaper: boolean,
): number => {
  let s = 0;
  for (const t of trades) {
    if (
      t.status === "settled" &&
      t.pnl !== null &&
      tradeMatchesPaperMode(t, isPaper)
    )
      s += t.pnl;
  }
  return Math.round(s * 100) / 100;
};

export const computeGiftedLineChartConfig = (
  visibleData: PnlChartDataPoint[],
  chartWidth: number,
): GiftedLineChartConfig => {
  if (visibleData.length < 2) {
    return {
      chartData: [] as any[],
      maxValue: 1,
      mostNeg: 0,
      step: 1,
      sections: 4,
      sectionsBelow: 0,
      stepHeight: Math.floor(CHART_HEIGHT / 4),
      spacing: 30,
    };
  }

  const data = visibleData.map((d) => ({
    value: d.cumulativePnl,
    label: "",
    labelTextStyle: {
      color: LABEL_COLOR,
      fontSize: 9,
      fontFamily: "monospace" as const,
      width: 70,
      textAlign: "center" as const,
    },
    date: formatEpochLocal(d.epochMs),
  }));

  const values = visibleData.map((d) => d.cumulativePnl);
  const dataMax = Math.max(0, ...values);
  const dataMin = Math.min(0, ...values);
  const range = Math.max(dataMax, Math.abs(dataMin), 0.5);
  const step = niceStep(range, 4);
  const maxVal = Math.max(
    step,
    Math.ceil((dataMax + step * 0.1) / step) * step,
  );
  const mostNeg =
    dataMin < 0
      ? Math.max(
          step,
          Math.ceil((Math.abs(dataMin) + step * 0.1) / step) * step,
        )
      : 0;
  const sections = Math.max(1, Math.round(maxVal / step));
  const sectionsBelow =
    mostNeg > 0 ? Math.max(1, Math.round(mostNeg / step)) : 0;
  const totalSections = sections + sectionsBelow;
  const stepH = Math.max(15, Math.floor(CHART_HEIGHT / totalSections));
  const dataLength = data.length;
  const sp = dataLength > 1 ? chartWidth / (dataLength - 1) : 30;

  return {
    chartData: data,
    maxValue: maxVal,
    mostNeg,
    step,
    sections,
    sectionsBelow,
    stepHeight: stepH,
    spacing: sp,
  };
};

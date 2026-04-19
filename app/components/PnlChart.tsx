import React, { useMemo, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  type LayoutChangeEvent,
} from "react-native";
import { useSelector, useDispatch } from "react-redux";
import { LineChart } from "react-native-gifted-charts";
import type { RootState } from "../store/store";
import type { TradeRecord } from "../lib/types";
import { fetchAllTradesOnce } from "../lib/fetchAllTrades";
import { setFullHistoryTrades } from "../store/tradesSlice";

interface DataPoint {
  time: string;
  epochMs: number;
  cumulativePnl: number;
}

type TimeRange = "1h" | "3h" | "6h" | "12h" | "all";

const TIME_RANGES: { key: TimeRange; label: string; ms: number | null }[] = [
  { key: "1h", label: "1H", ms: 3_600_000 },
  { key: "3h", label: "3H", ms: 3 * 3_600_000 },
  { key: "6h", label: "6H", ms: 6 * 3_600_000 },
  { key: "12h", label: "12H", ms: 12 * 3_600_000 },
  { key: "all", label: "ALL", ms: null },
];

function utcDatePrefix(iso: string): string {
  return iso.slice(0, 10);
}

function currentUtcDatePrefix(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Cumulative settled P&L over one day (UTC), for intraday range buttons. */
function buildTodayPnlSeries(
  trades: TradeRecord[],
  isPaper: boolean,
): DataPoint[] {
  const day = currentUtcDatePrefix();
  const settled = trades
    .filter(
      (t) =>
        t.status === "settled" &&
        t.pnl !== null &&
        t.settledAt &&
        utcDatePrefix(t.settledAt) === day &&
        (t.paperTrade === undefined || t.paperTrade === isPaper),
    )
    .sort(
      (a, b) =>
        new Date(a.settledAt!).getTime() - new Date(b.settledAt!).getTime(),
    );

  return cumulativeSeriesFromSettled(settled);
}

/** Cumulative settled P&L across all time, sorted by settlement (ALL range). */
function buildAllTimePnlSeries(
  trades: TradeRecord[],
  isPaper: boolean,
): DataPoint[] {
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

function cumulativeSeriesFromSettled(
  settled: NonNullable<TradeRecord>[],
): DataPoint[] {
  if (settled.length === 0) return [];

  const firstIso = settled[0]!.settledAt!;
  const firstEpoch = new Date(firstIso).getTime();
  const firstHms =
    firstIso.length >= 19
      ? firstIso.slice(11, 19)
      : new Date(firstIso).toISOString().slice(11, 19);

  const points: DataPoint[] = [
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

function filterDataForWindow(
  fullData: DataPoint[],
  windowStartMs: number,
  windowEndMs: number,
): DataPoint[] {
  if (fullData.length === 0) return [];

  const inWindow = fullData.filter(
    (d) => d.epochMs >= windowStartMs && d.epochMs <= windowEndMs,
  );

  const beforeWindow = fullData.filter((d) => d.epochMs < windowStartMs);
  if (beforeWindow.length > 0) {
    const lastBefore = beforeWindow[beforeWindow.length - 1]!;
    inWindow.unshift({
      time: new Date(windowStartMs).toISOString().slice(11, 19) + "Z",
      epochMs: windowStartMs,
      cumulativePnl: lastBefore.cumulativePnl,
    });
  }

  return inWindow;
}

function sumAllTimeSettledPnl(trades: TradeRecord[], isPaper: boolean): number {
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

function niceStep(range: number, targetTicks: number): number {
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

function formatEpochLocal(epochMs: number): string {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const POSITIVE_COLOR = "#10b981";
const NEGATIVE_COLOR = "#ef4444";
const LABEL_COLOR = "#6b7280";

const CHART_HEIGHT = 180;
const Y_AXIS_WIDTH = 50;

export default function PnlChart() {
  const dispatch = useDispatch();
  const recentTrades = useSelector((s: RootState) => s.trades.recentTrades);
  const fullHistoryTrades = useSelector(
    (s: RootState) => s.trades.fullHistoryTrades,
  );
  const fullHistoryStale = useSelector(
    (s: RootState) => s.trades.fullHistoryStale,
  );
  /** Chart + all-time totals: explicit full fetch when available; else last 200 from listener. */
  const chartTrades = fullHistoryTrades ?? recentTrades;
  const chartIsPartial = fullHistoryTrades === null;

  const status = useSelector((s: RootState) => s.bot.status);
  const cfg = useSelector((s: RootState) => s.bot.config);
  const isPaper =
    typeof status?.paperTradeOverride === "boolean"
      ? status.paperTradeOverride
      : (cfg?.paperTrade ?? true);
  const todayData = useMemo(
    () => buildTodayPnlSeries(chartTrades, isPaper),
    [chartTrades, isPaper],
  );
  const allTimeData = useMemo(
    () => buildAllTimePnlSeries(chartTrades, isPaper),
    [chartTrades, isPaper],
  );
  const allTimeTotal = useMemo(
    () => sumAllTimeSettledPnl(chartTrades, isPaper),
    [chartTrades, isPaper],
  );
  const [selectedRange, setSelectedRange] = useState<TimeRange>("6h");
  const [fullHistoryLoading, setFullHistoryLoading] = useState(false);
  const [fullHistoryError, setFullHistoryError] = useState<string | null>(null);

  const loadFullHistory = useCallback(async () => {
    setFullHistoryLoading(true);
    setFullHistoryError(null);
    try {
      const all = await fetchAllTradesOnce();
      dispatch(setFullHistoryTrades(all));
    } catch (e) {
      setFullHistoryError(e instanceof Error ? e.message : String(e));
    } finally {
      setFullHistoryLoading(false);
    }
  }, [dispatch]);

  const [containerWidth, setContainerWidth] = useState(0);
  const [pointerIdx, setPointerIdx] = useState(-1);

  const visibleData = useMemo(() => {
    if (selectedRange === "all") {
      return allTimeData;
    }
    if (todayData.length === 0) return todayData;
    const rangeCfg = TIME_RANGES.find((r) => r.key === selectedRange)!;
    const now = Date.now();
    return filterDataForWindow(todayData, now - rangeCfg.ms!, now);
  }, [todayData, allTimeData, selectedRange]);

  const onContainerLayout = useCallback((e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  }, []);

  const headlineSeries = selectedRange === "all" ? allTimeData : todayData;
  const lastPnl =
    headlineSeries.length > 0
      ? headlineSeries[headlineSeries.length - 1]!.cumulativePnl
      : 0;
  const hasAnyData = allTimeData.length >= 2;
  const showEmptyWindow = visibleData.length < 2;

  const chartWidth = Math.max(100, containerWidth - Y_AXIS_WIDTH - 20);
  const chartLineColor = lastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR;

  const chartConfig = useMemo(() => {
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

    const hideXLabels = selectedRange === "12h" || selectedRange === "all";
    const maxLabels = Math.max(3, Math.floor(chartWidth / 90));
    const labelInterval = Math.max(
      1,
      Math.floor(visibleData.length / maxLabels),
    );

    const data = visibleData.map((d, i) => ({
      value: d.cumulativePnl,
      label:
        !hideXLabels &&
        (i % labelInterval === 0 || i === visibleData.length - 1)
          ? formatEpochLocal(d.epochMs)
          : "",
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
    const sp = data.length > 1 ? chartWidth / (data.length - 1) : 30;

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
  }, [visibleData, chartWidth, selectedRange]);

  if (!hasAnyData) {
    return (
      <View style={styles.container} onLayout={onContainerLayout}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>P&L</Text>
          <Text style={[styles.totalValue, { color: LABEL_COLOR }]}>$0.00</Text>
        </View>
        <Text style={styles.subtitle}>
          All-time settled: {allTimeTotal >= 0 ? "+" : ""}$
          {allTimeTotal.toFixed(2)}
          {chartIsPartial ? " · last 200 trades (live)" : ""}
        </Text>
        <View style={styles.historyActions}>
          <Pressable
            style={[
              styles.loadHistoryBtn,
              fullHistoryLoading && styles.loadHistoryBtnDisabled,
            ]}
            onPress={loadFullHistory}
            disabled={fullHistoryLoading}
          >
            {fullHistoryLoading ? (
              <ActivityIndicator color="#d1d5db" size="small" />
            ) : (
              <Text style={styles.loadHistoryBtnText}>
                {chartIsPartial ? "Load full history" : "Refresh full history"}
              </Text>
            )}
          </Pressable>
        </View>
        {fullHistoryError ? (
          <Text style={styles.errorText}>{fullHistoryError}</Text>
        ) : null}
        <View style={styles.emptyBox}>
          <Text style={styles.placeholder}>
            {chartIsPartial
              ? "No settled trades in the live sample — load full history above if you have older settlements."
              : "No settled trades yet"}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container} onLayout={onContainerLayout}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>
          {selectedRange === "all" ? "P&L (ALL TIME)" : "P&L TODAY"}
        </Text>
        <Text
          style={[
            styles.totalValue,
            { color: lastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR },
          ]}
        >
          {lastPnl >= 0 ? "+" : ""}${lastPnl.toFixed(2)}
        </Text>
      </View>
      <Text style={styles.subtitle}>
        All-time settled: {allTimeTotal >= 0 ? "+" : ""}$
        {allTimeTotal.toFixed(2)}
        {chartIsPartial
          ? " · last 200 trades (live)"
          : fullHistoryStale
            ? " · full history (may be outdated)"
            : selectedRange === "all"
              ? " · full history"
              : ""}
      </Text>

      <View style={styles.historyActions}>
        <Pressable
          style={[
            styles.loadHistoryBtn,
            fullHistoryLoading && styles.loadHistoryBtnDisabled,
          ]}
          onPress={loadFullHistory}
          disabled={fullHistoryLoading}
        >
          {fullHistoryLoading ? (
            <ActivityIndicator color="#d1d5db" size="small" />
          ) : (
            <Text style={styles.loadHistoryBtnText}>
              {chartIsPartial ? "Load full history" : "Refresh full history"}
            </Text>
          )}
        </Pressable>
      </View>
      {fullHistoryError ? (
        <Text style={styles.errorText}>{fullHistoryError}</Text>
      ) : null}

      <View style={styles.rangeRow}>
        {TIME_RANGES.map((r) => (
          <Pressable
            key={r.key}
            onPress={() => setSelectedRange(r.key)}
            style={[
              styles.rangeBtn,
              selectedRange === r.key && styles.rangeBtnActive,
            ]}
          >
            <Text
              style={[
                styles.rangeBtnText,
                selectedRange === r.key && styles.rangeBtnTextActive,
              ]}
            >
              {r.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {showEmptyWindow ? (
        <View style={styles.emptyBox}>
          <Text style={styles.placeholder}>No settlements in this window</Text>
        </View>
      ) : (
        <>
          {pointerIdx >= 0 && pointerIdx < visibleData.length && (
            <View style={styles.pointerBar}>
              <Text
                style={[
                  styles.pointerPnl,
                  {
                    color:
                      visibleData[pointerIdx]!.cumulativePnl >= 0
                        ? POSITIVE_COLOR
                        : NEGATIVE_COLOR,
                  },
                ]}
              >
                {visibleData[pointerIdx]!.cumulativePnl >= 0 ? "+" : ""}$
                {visibleData[pointerIdx]!.cumulativePnl.toFixed(2)}
              </Text>
              <Text style={styles.pointerTime}>
                {formatEpochLocal(visibleData[pointerIdx]!.epochMs)}
              </Text>
            </View>
          )}
          <View style={styles.chartWrap}>
            <LineChart
              data={chartConfig.chartData}
              width={chartWidth}
              stepHeight={chartConfig.stepHeight}
              spacing={chartConfig.spacing}
              initialSpacing={0}
              endSpacing={0}
              curved
              color={chartLineColor}
              thickness={2}
              hideDataPoints
              areaChart
              startFillColor={chartLineColor}
              endFillColor={chartLineColor}
              startOpacity={0.25}
              endOpacity={0.01}
              maxValue={chartConfig.maxValue}
              mostNegativeValue={chartConfig.mostNeg}
              stepValue={chartConfig.step}
              noOfSections={chartConfig.sections}
              noOfSectionsBelowXAxis={chartConfig.sectionsBelow}
              yAxisColor="#374151"
              xAxisColor="#374151"
              yAxisTextStyle={{
                color: LABEL_COLOR,
                fontSize: 9,
                fontFamily: "monospace",
              }}
              yAxisLabelWidth={Y_AXIS_WIDTH}
              formatYLabel={(val: string) => {
                const n = parseFloat(val);
                if (isNaN(n)) return val;
                const sign = n >= 0 ? "+" : "-";
                return `${sign}$${Math.abs(n).toFixed(n % 1 === 0 ? 0 : 2)}`;
              }}
              rulesColor="#1f2937"
              rulesType="solid"
              showReferenceLine1
              referenceLine1Position={0}
              referenceLine1Config={{
                color: "#4b5563",
                dashWidth: 4,
                dashGap: 4,
                thickness: 1,
              }}
              backgroundColor="transparent"
              xAxisLabelTextStyle={{
                color: LABEL_COLOR,
                fontSize: 8,
                fontFamily: "monospace",
              }}
              getPointerProps={(p: any) => setPointerIdx(p?.pointerIndex ?? -1)}
              pointerConfig={{
                pointerStripHeight:
                  chartConfig.stepHeight *
                  (chartConfig.sections + chartConfig.sectionsBelow),
                pointerStripColor: "#9ca3af",
                pointerStripWidth: 1,
                pointerColor: chartLineColor,
                radius: 6,
                activatePointersOnLongPress: false,
                pointerLabelWidth: 0,
                pointerLabelHeight: 0,
              }}
              disableScroll
            />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#111827",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#1f2937",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  title: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  subtitle: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 6,
  },
  historyActions: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
    gap: 8,
  },
  loadHistoryBtn: {
    alignSelf: "flex-start",
    backgroundColor: "#1e3a8a",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  loadHistoryBtnDisabled: {
    opacity: 0.6,
  },
  loadHistoryBtnText: {
    color: "#d1d5db",
    fontSize: 11,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  errorText: {
    color: "#f87171",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 6,
  },
  totalValue: {
    fontSize: 14,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  emptyBox: {
    height: 160,
    justifyContent: "center",
    alignItems: "center",
  },
  placeholder: {
    color: "#6b7280",
    fontSize: 12,
    fontStyle: "italic",
    fontFamily: "monospace",
  },
  rangeRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 8,
  },
  rangeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#374151",
    backgroundColor: "transparent",
  },
  rangeBtnActive: {
    backgroundColor: "#374151",
    borderColor: "#6b7280",
  },
  rangeBtnText: {
    color: "#6b7280",
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  rangeBtnTextActive: {
    color: "#e5e7eb",
  },
  chartWrap: {
    overflow: "visible",
  },
  pointerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#1f2937",
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 6,
  },
  pointerPnl: {
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  pointerTime: {
    fontSize: 10,
    color: "#9ca3af",
    fontFamily: "monospace",
    marginTop: 2,
  },
});

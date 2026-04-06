import React, { useMemo, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  type LayoutChangeEvent,
} from "react-native";
import { useSelector } from "react-redux";
import { LineChart } from "react-native-gifted-charts";
import type { RootState } from "../store/store";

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

function buildTodayPnlSeries(
  trades: RootState["trades"]["trades"],
): DataPoint[] {
  const day = currentUtcDatePrefix();
  const settled = trades
    .filter(
      (t) =>
        t.status === "settled" &&
        t.pnl !== null &&
        t.settledAt &&
        utcDatePrefix(t.settledAt) === day,
    )
    .sort(
      (a, b) =>
        new Date(a.settledAt!).getTime() - new Date(b.settledAt!).getTime(),
    );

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
      iso.length >= 19 ? iso.slice(11, 19) : new Date(iso).toISOString().slice(11, 19);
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

function sumAllTimeSettledPnl(
  trades: RootState["trades"]["trades"],
): number {
  let s = 0;
  for (const t of trades) {
    if (t.status === "settled" && t.pnl !== null) s += t.pnl;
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
  const trades = useSelector((s: RootState) => s.trades.trades);
  const fullData = useMemo(() => buildTodayPnlSeries(trades), [trades]);
  const allTimeTotal = useMemo(() => sumAllTimeSettledPnl(trades), [trades]);
  const [selectedRange, setSelectedRange] = useState<TimeRange>("6h");
  const [containerWidth, setContainerWidth] = useState(0);

  const visibleData = useMemo(() => {
    if (fullData.length === 0) return fullData;
    const rangeCfg = TIME_RANGES.find((r) => r.key === selectedRange)!;
    if (rangeCfg.ms == null) return fullData;
    const now = Date.now();
    return filterDataForWindow(fullData, now - rangeCfg.ms, now);
  }, [fullData, selectedRange]);

  const onContainerLayout = useCallback((e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  }, []);

  const lastPnl =
    fullData.length > 0
      ? fullData[fullData.length - 1]!.cumulativePnl
      : 0;
  const hasAnyData = fullData.length >= 2;
  const showEmptyWindow = visibleData.length < 2;

  const lineColor = lastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR;

  const chartWidth = Math.max(100, containerWidth - Y_AXIS_WIDTH - 20);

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

    const labelCount = 5;
    const labelInterval = Math.max(
      1,
      Math.floor(visibleData.length / labelCount),
    );

    const data = visibleData.map((d, i) => ({
      value: d.cumulativePnl,
      label:
        i % labelInterval === 0 || i === visibleData.length - 1
          ? formatEpochLocal(d.epochMs)
          : "",
      labelTextStyle: {
        color: LABEL_COLOR,
        fontSize: 8,
        fontFamily: "monospace" as const,
        width: 52,
        textAlign: "center" as const,
      },
      date: formatEpochLocal(d.epochMs),
    }));

    const values = visibleData.map((d) => d.cumulativePnl);
    const dataMax = Math.max(0, ...values);
    const dataMin = Math.min(0, ...values);
    const range = Math.max(dataMax, Math.abs(dataMin), 0.5);
    const step = niceStep(range, 4);
    const maxVal = Math.max(step, Math.ceil((dataMax + step * 0.1) / step) * step);
    const mostNeg =
      dataMin < 0
        ? Math.max(step, Math.ceil((Math.abs(dataMin) + step * 0.1) / step) * step)
        : 0;
    const sections = Math.max(1, Math.round(maxVal / step));
    const sectionsBelow = mostNeg > 0 ? Math.max(1, Math.round(mostNeg / step)) : 0;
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
  }, [visibleData, chartWidth]);

  if (!hasAnyData) {
    return (
      <View style={styles.container} onLayout={onContainerLayout}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>P&amp;L TODAY</Text>
          <Text style={[styles.totalValue, { color: LABEL_COLOR }]}>
            $0.00
          </Text>
        </View>
        <Text style={styles.subtitle}>
          All-time settled: {allTimeTotal >= 0 ? "+" : ""}$
          {allTimeTotal.toFixed(2)}
        </Text>
        <View style={styles.emptyBox}>
          <Text style={styles.placeholder}>No settlements yet today</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container} onLayout={onContainerLayout}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>P&amp;L TODAY</Text>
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
      </Text>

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
          <Text style={styles.placeholder}>
            No settlements in this window
          </Text>
        </View>
      ) : (
        <View style={styles.chartWrap}>
          <LineChart
            data={chartConfig.chartData}
            width={chartWidth}
            stepHeight={chartConfig.stepHeight}
            spacing={chartConfig.spacing}
            initialSpacing={0}
            endSpacing={0}
            curved
            color={lineColor}
            thickness={2}
            hideDataPoints
            areaChart
            startFillColor={lineColor}
            endFillColor={lineColor}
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
            pointerConfig={{
              pointerStripHeight: chartConfig.stepHeight * (chartConfig.sections + chartConfig.sectionsBelow),
              pointerStripColor: "#9ca3af",
              pointerStripWidth: 1,
              strokeDashArray: [4, 4],
              pointerColor: lineColor,
              radius: 6,
              pointerLabelWidth: 120,
              pointerLabelHeight: 70,
              activatePointersOnLongPress: false,
              autoAdjustPointerLabelPosition: true,
              pointerLabelComponent: (items: any[]) => {
                const item = items?.[0];
                if (!item) return <View />;
                const pnl = item.value as number;
                const time = item.date ?? "";
                return (
                  <View style={styles.pointerLabel}>
                    <Text
                      style={[
                        styles.pointerPnl,
                        {
                          color:
                            pnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR,
                        },
                      ]}
                    >
                      {pnl >= 0 ? "+" : ""}${pnl.toFixed(2)}
                    </Text>
                    <Text style={styles.pointerTime}>{time}</Text>
                  </View>
                );
              },
            }}
            disableScroll
          />
        </View>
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
    marginBottom: 8,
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
    overflow: "hidden",
  },
  pointerLabel: {
    backgroundColor: "#1f2937",
    borderWidth: 1,
    borderColor: "#374151",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: "center",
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

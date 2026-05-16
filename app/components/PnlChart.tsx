import React, { useMemo, useState, useCallback, useEffect } from "react";
import { View, Text, StyleSheet, type LayoutChangeEvent } from "react-native";
import { useSelector } from "react-redux";
import { LineChart } from "react-native-gifted-charts";
import type { RootState } from "../store/store";
import { useFullHistoryTrades } from "../hooks/useFullHistoryTrades";
import {
  buildRollingWindowPnlSeries,
  buildAllTimePnlSeries,
  niceStep,
  formatEpochLocal,
  formatEpochPointerLabel,
} from "./utils/pnlChart";
import { theme } from "../lib/theme";
import ActionButton from "./ActionButton";
import HapticPressable from "./HapticPressable";

type TimeRange = "1d" | "3d" | "7d" | "15d" | "30d" | "all";

const MS_HOUR = 3_600_000;
const MS_DAY = 24 * MS_HOUR;

const TIME_RANGES: { key: TimeRange; label: string; ms: number | null }[] = [
  { key: "1d", label: "1D", ms: 24 * MS_HOUR },
  { key: "3d", label: "3D", ms: 3 * MS_DAY },
  { key: "7d", label: "7D", ms: 7 * MS_DAY },
  { key: "15d", label: "15D", ms: 15 * MS_DAY },
  { key: "30d", label: "30D", ms: 30 * MS_DAY },
  { key: "all", label: "ALL", ms: null },
];

const POSITIVE_COLOR = theme.success;
const NEGATIVE_COLOR = theme.error;
const LABEL_COLOR = theme.textSubtle;

const CHART_HEIGHT = 180;
const Y_AXIS_WIDTH = 50;

export default function PnlChart() {
  const {
    datasetTrades: chartTrades,
    isPartialDataset: chartIsPartial,
    loadFullHistory,
    loading: fullHistoryLoading,
    error: fullHistoryError,
  } = useFullHistoryTrades();

  const status = useSelector((s: RootState) => s.bot.status);
  const cfg = useSelector((s: RootState) => s.bot.config);
  const isPaper =
    typeof status?.paperTradeOverride === "boolean"
      ? status.paperTradeOverride
      : (cfg?.paperTrade ?? true);
  /** Wall clock so rolling windows advance while the dashboard stays open. */
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const allTimeData = useMemo(
    () => buildAllTimePnlSeries(chartTrades, isPaper),
    [chartTrades, isPaper],
  );
  const [selectedRange, setSelectedRange] = useState<TimeRange>("all");

  const [containerWidth, setContainerWidth] = useState(0);
  const [pointerIdx, setPointerIdx] = useState(-1);

  const visibleData = useMemo(() => {
    if (selectedRange === "all") {
      return allTimeData;
    }
    const rangeCfg = TIME_RANGES.find((r) => r.key === selectedRange)!;
    return buildRollingWindowPnlSeries(
      chartTrades,
      isPaper,
      nowMs - rangeCfg.ms!,
      nowMs,
    );
  }, [chartTrades, isPaper, allTimeData, selectedRange, nowMs]);

  const onContainerLayout = useCallback((e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  }, []);

  const lastPnl = useMemo(() => {
    if (visibleData.length === 0) return 0;
    return visibleData[visibleData.length - 1]!.cumulativePnl;
  }, [visibleData]);

  const rangeLabel =
    TIME_RANGES.find((r) => r.key === selectedRange)?.label ?? "";
  const hasAnyData = allTimeData.length >= 2;
  const showEmptyWindow = visibleData.length < 2;
  const fullHistoryAccessibilityLabel = chartIsPartial
    ? "Load full history"
    : "Refresh full history";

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
          <Text style={styles.title}>P&L</Text>
          <View style={styles.headerRight}>
            <Text style={[styles.totalValue, { color: LABEL_COLOR }]}>
              $0.00
            </Text>
            <ActionButton
              iconName="refresh"
              accessibilityLabel={fullHistoryAccessibilityLabel}
              onPress={loadFullHistory}
              loading={fullHistoryLoading}
            />
          </View>
        </View>
        {fullHistoryError ? (
          <Text style={styles.errorText}>{fullHistoryError}</Text>
        ) : null}
        <View style={styles.emptyBox}>
          <Text style={styles.placeholder}>
            {chartIsPartial
              ? "No settled trades in the live sample — tap the refresh icon if you have older settlements."
              : "No settled trades yet"}
          </Text>
        </View>
      </View>
    );
  }

  const rangePromt =
    selectedRange === "all"
      ? "P&L (ALL TIME): "
      : selectedRange === "1d"
        ? "P&L TODAY: "
        : `P&L (LAST ${rangeLabel}): `;

  return (
    <View style={styles.container} onLayout={onContainerLayout}>
      <View style={styles.headerRow}>
        <Text
          style={[
            styles.title,
            { color: lastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR },
          ]}
          numberOfLines={1}
        >
          {`${rangePromt} ${lastPnl >= 0 ? "+" : ""}${lastPnl.toFixed(2)}`}
        </Text>
        <View style={styles.headerRight}>
          <ActionButton
            iconName="refresh"
            accessibilityLabel={fullHistoryAccessibilityLabel}
            onPress={loadFullHistory}
            loading={fullHistoryLoading}
          />
        </View>
      </View>
      {fullHistoryError ? (
        <Text style={styles.errorText}>{fullHistoryError}</Text>
      ) : null}

      <View style={styles.rangeRow}>
        {TIME_RANGES.map((r) => (
          <HapticPressable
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
          </HapticPressable>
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
                {formatEpochPointerLabel(visibleData[pointerIdx]!.epochMs)}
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
              yAxisColor={theme.chartAxis}
              xAxisColor={theme.chartAxis}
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
              rulesColor={theme.chartRule}
              rulesType="solid"
              backgroundColor="transparent"
              xAxisLabelTextStyle={{
                color: LABEL_COLOR,
                fontSize: 8,
                fontFamily: "monospace",
              }}
              getPointerProps={(p: any) => setPointerIdx(p?.pointerIndex ?? -1)}
              pointerConfig={{
                pointerStripWidth: 0,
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
    backgroundColor: theme.panel,
    padding: 12,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.border,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    gap: 8,
  },
  title: {
    flex: 1,
    minWidth: 0,
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 0,
  },
  errorText: {
    color: theme.errorSoft,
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
    color: theme.textSubtle,
    fontSize: 12,
    fontStyle: "italic",
    fontFamily: "monospace",
  },
  rangeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  rangeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: theme.borderStrong,
    backgroundColor: theme.transparent,
  },
  rangeBtnActive: {
    backgroundColor: theme.progressTrack,
    borderColor: theme.textSubtle,
  },
  rangeBtnText: {
    color: theme.textSubtle,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  rangeBtnTextActive: {
    color: theme.textPrimary,
  },
  chartWrap: {
    overflow: "visible",
  },
  pointerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: theme.card,
    borderRadius: theme.radiusCard,
    borderWidth: 1,
    borderColor: theme.border,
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
    color: theme.textMuted,
    fontFamily: "monospace",
    marginTop: 2,
  },
});

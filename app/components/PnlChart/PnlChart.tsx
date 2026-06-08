import React, {
  FC,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { View, Text, StyleSheet, useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { useAppSelector } from "../../store/store";
import {
  selectBotConfig,
  selectBotStatus,
  selectRecentTradesHydrated,
} from "../../store/selectors";
import { useAllTimePnlSeries } from "../../hooks/useAllTimePnlSeries";
import { useAnalyticsFilteredTrades } from "../../hooks/useAnalyticsFilteredTrades";
import { useFullHistoryTrades } from "../../hooks/useFullHistoryTrades";
import { useToast } from "../../context/ToastContext";
import { theme } from "../../utils/theme";
import { isPaperTradingEffective } from "../../utils/paperTrading";
import ActionButton from "../ActionButton/ActionButton";
import RangeSelector from "./RangeSelector";
import PnlLineChartSection from "./PnlLineChartSection";
import PnlChartSkeleton from "./PnlChartSkeleton";
import { dashboardPanelContainer } from "../../constants/dashboardChrome";
import {
  LABEL_COLOR,
  NEGATIVE_COLOR,
  POSITIVE_COLOR,
  PNL_CHART_NOW_TICK_MS,
  TIME_RANGES,
  Y_AXIS_WIDTH,
} from "./constants";
import type { TimeRange } from "./types";
import {
  buildRollingWindowPnlSeries,
  computeGiftedLineChartConfig,
  midnightEtMs,
} from "./utils";

const PnlChart: FC = () => {
  const { width: windowWidth } = useWindowDimensions();
  const {
    datasetTrades: chartTrades,
    isPartialDataset: chartIsPartial,
    loadFullHistory,
    loading: fullHistoryLoading,
    error: fullHistoryError,
  } = useFullHistoryTrades();

  const status = useAppSelector(selectBotStatus);
  const cfg = useAppSelector(selectBotConfig);
  const tradesHydrated = useAppSelector(selectRecentTradesHydrated);
  const { showToast } = useToast();

  const isPaper = isPaperTradingEffective(status, cfg);

  const chartTradesFiltered = useAnalyticsFilteredTrades(chartTrades);

  /** Wall clock so rolling windows advance while the dashboard stays open. */
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), PNL_CHART_NOW_TICK_MS);
    return () => clearInterval(id);
  }, []);

  const allTimeData = useAllTimePnlSeries(chartTradesFiltered, isPaper);

  const [selectedRange, setSelectedRange] = useState<TimeRange>("all");

  const [containerWidth, setContainerWidth] = useState(0);
  const [pointerIdx, setPointerIdx] = useState(-1);

  const visibleData = useMemo(() => {
    if (selectedRange === "all") {
      return allTimeData;
    }
    if (selectedRange === "1d") {
      return buildRollingWindowPnlSeries(
        chartTradesFiltered,
        isPaper,
        midnightEtMs(nowMs),
        nowMs,
      );
    }
    const rangeCfg = TIME_RANGES.find((r) => r.key === selectedRange)!;
    return buildRollingWindowPnlSeries(
      chartTradesFiltered,
      isPaper,
      nowMs - rangeCfg.ms!,
      nowMs,
    );
  }, [chartTradesFiltered, isPaper, allTimeData, selectedRange, nowMs]);

  const onContainerLayout = useCallback((e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  }, []);

  const onPointerProps = useCallback((p: any) => {
    /** Library keeps `pointerIndex` after lift-off; `pointerX` resets after `pointerVanishDelay`. */
    const px = p?.pointerX;
    if (typeof px !== "number" || !Number.isFinite(px) || px <= 0) {
      setPointerIdx(-1);
      return;
    }
    const idx = p?.pointerIndex;
    setPointerIdx(typeof idx === "number" ? idx : -1);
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

  const handleRefreshFullHistory = useCallback(async () => {
    const ok = await loadFullHistory();
    if (ok) {
      showToast({
        message: chartIsPartial
          ? "Full history loaded"
          : "P&L history refreshed",
        type: "success",
      });
    } else {
      showToast({ message: "P&L refresh failed", type: "error" });
    }
  }, [chartIsPartial, loadFullHistory, showToast]);

  /** Avoid gifted-charts sizing at 100px until layout: switching from skeleton remounted width at 0. */
  const layoutChartWidthBasis =
    containerWidth > 0 ? containerWidth : Math.max(200, windowWidth - 40);
  const chartWidth = Math.max(100, layoutChartWidthBasis - Y_AXIS_WIDTH - 20);
  const chartLineColor = lastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR;

  const chartConfig = useMemo(
    () => computeGiftedLineChartConfig(visibleData, chartWidth),
    [visibleData, chartWidth],
  );

  const rangePromt =
    selectedRange === "all"
      ? "P&L (ALL TIME): "
      : selectedRange === "1d"
        ? "P&L TODAY: "
        : `P&L (LAST ${rangeLabel}): `;

  return (
    <View style={styles.container} onLayout={onContainerLayout}>
      {!tradesHydrated ? (
        <PnlChartSkeleton embedded />
      ) : !hasAnyData ? (
        <>
          <View style={styles.headerRow}>
            <Text style={styles.title}>P&L</Text>
            <View style={styles.headerRight}>
              <Text style={[styles.totalValue, { color: LABEL_COLOR }]}>
                $0.00
              </Text>
              <ActionButton
                iconName="refresh"
                accessibilityLabel={fullHistoryAccessibilityLabel}
                onPress={handleRefreshFullHistory}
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
        </>
      ) : (
        <>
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
                onPress={handleRefreshFullHistory}
                loading={fullHistoryLoading}
              />
            </View>
          </View>
          {fullHistoryError ? (
            <Text style={styles.errorText}>{fullHistoryError}</Text>
          ) : null}

          <RangeSelector
            selectedRange={selectedRange}
            onSelect={setSelectedRange}
          />

          {showEmptyWindow ? (
            <View style={styles.emptyBox}>
              <Text style={styles.placeholder}>
                No settlements in this window
              </Text>
            </View>
          ) : (
            <PnlLineChartSection
              visibleData={visibleData}
              chartWidth={chartWidth}
              chartConfig={chartConfig}
              chartLineColor={chartLineColor}
              pointerIdx={pointerIdx}
              onPointerProps={onPointerProps}
            />
          )}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...dashboardPanelContainer,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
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
});

export default memo(PnlChart);

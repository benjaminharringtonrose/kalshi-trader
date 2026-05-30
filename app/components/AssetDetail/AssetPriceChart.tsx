import React, {
  FC,
  memo,
  useCallback,
  useMemo,
  useState,
} from "react";
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  type LayoutChangeEvent,
} from "react-native";
import { LineChart } from "react-native-gifted-charts";
import HapticPressable from "../HapticPressable/HapticPressable";
import { theme } from "../../utils/theme";
import { useAssetCandleSeries } from "../../hooks/useAssetCandleSeries";
import {
  dashboardPanelContainer,
  dashboardPanelHeaderRow,
  dashboardSectionTitleText,
} from "../../constants/dashboardChrome";
import {
  ASSET_CHART_HEIGHT,
  ASSET_CHART_Y_AXIS_WIDTH,
  ASSET_PRICE_RANGES,
  type AssetPriceRange,
} from "./constants";
import {
  computeAssetPriceChartConfig,
  formatAssetPrice,
  ASSET_CHART_LABEL,
} from "./assetPriceChartUtils";

interface AssetPriceChartProps {
  productId: string;
  symbol: string;
  livePrice: number | null;
}

const AssetPriceChart: FC<AssetPriceChartProps> = ({
  productId,
  symbol,
  livePrice,
}) => {
  const [range, setRange] = useState<AssetPriceRange>("24h");
  const [containerWidth, setContainerWidth] = useState(0);
  const [pointerIdx, setPointerIdx] = useState(-1);
  const { width: windowWidth } = useWindowDimensions();

  const { points, loading, error } = useAssetCandleSeries(
    productId,
    range,
    livePrice,
  );

  const chartWidth = Math.max(
    0,
    (containerWidth || windowWidth) - ASSET_CHART_Y_AXIS_WIDTH - 8,
  );

  const chartConfig = useMemo(
    () => computeAssetPriceChartConfig(points, chartWidth),
    [points, chartWidth],
  );

  const onContainerLayout = useCallback((e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  }, []);

  const onPointerProps = useCallback((p: { pointerIndex?: number; pointerX?: number }) => {
    const px = p?.pointerX;
    if (typeof px !== "number" || !Number.isFinite(px) || px <= 0) {
      setPointerIdx(-1);
      return;
    }
    const idx = p?.pointerIndex;
    setPointerIdx(typeof idx === "number" ? idx : -1);
  }, []);

  const scrubPoint =
    pointerIdx >= 0 && pointerIdx < points.length
      ? points[pointerIdx]
      : null;

  const rangeChangePct = useMemo(() => {
    if (points.length < 2) return null;
    const first = points[0]!.price;
    const last = points[points.length - 1]!.price;
    if (first <= 0) return null;
    return ((last - first) / first) * 100;
  }, [points]);

  const rangeLabel =
    ASSET_PRICE_RANGES.find((r) => r.key === range)?.label ?? "";

  return (
    <View style={styles.panel} onLayout={onContainerLayout}>
      <View style={styles.header}>
        <Text style={styles.title}>Price chart</Text>
        {rangeChangePct != null ? (
          <Text
            style={[
              styles.rangeDelta,
              {
                color:
                  rangeChangePct >= 0 ? theme.success : theme.error,
              },
            ]}
          >
            {rangeChangePct >= 0 ? "+" : ""}
            {rangeChangePct.toFixed(2)}% ({rangeLabel})
          </Text>
        ) : null}
      </View>

      <View style={styles.rangeRow}>
        {ASSET_PRICE_RANGES.map((r) => (
          <HapticPressable
            key={r.key}
            onPress={() => setRange(r.key)}
            style={[
              styles.rangeBtn,
              range === r.key && styles.rangeBtnActive,
            ]}
          >
            <Text
              style={[
                styles.rangeBtnText,
                range === r.key && styles.rangeBtnTextActive,
              ]}
            >
              {r.label}
            </Text>
          </HapticPressable>
        ))}
      </View>

      {loading && points.length < 2 ? (
        <Text style={styles.status}>Loading chart…</Text>
      ) : error && points.length < 2 ? (
        <Text style={styles.status}>{error}</Text>
      ) : chartConfig.chartData.length >= 2 ? (
        <>
          <View style={styles.pointerSlot}>
            {scrubPoint ? (
              <View style={styles.pointerBar}>
                <Text style={styles.pointerPrice}>
                  ${formatAssetPrice(scrubPoint.price, symbol)}
                </Text>
                <Text style={styles.pointerTime}>
                  {new Date(scrubPoint.epochMs).toLocaleString()}
                </Text>
              </View>
            ) : (
              <View style={styles.pointerBarPlaceholder} />
            )}
          </View>
          <LineChart
            data={chartConfig.chartData}
            width={chartWidth}
            height={ASSET_CHART_HEIGHT}
            stepHeight={chartConfig.stepHeight}
            spacing={chartConfig.spacing}
            initialSpacing={0}
            endSpacing={0}
            curved
            color={chartConfig.lineColor}
            thickness={2}
            hideDataPoints
            areaChart
            startFillColor={chartConfig.lineColor}
            endFillColor={chartConfig.lineColor}
            startOpacity={0.22}
            endOpacity={0.01}
            maxValue={chartConfig.maxValue}
            stepValue={chartConfig.step}
            noOfSections={chartConfig.sections}
            yAxisColor={theme.chartAxis}
            xAxisColor={theme.chartAxis}
            yAxisTextStyle={{
              color: ASSET_CHART_LABEL,
              fontSize: 9,
              fontFamily: "monospace",
            }}
            yAxisLabelWidth={ASSET_CHART_Y_AXIS_WIDTH}
            formatYLabel={(val: string) => {
              const n = parseFloat(val);
              if (!Number.isFinite(n)) return val;
              return formatAssetPrice(n + chartConfig.minValue, symbol);
            }}
            rulesColor={theme.chartRule}
            rulesType="solid"
            backgroundColor="transparent"
            getPointerProps={onPointerProps}
            pointerConfig={{
              pointerStripWidth: 0,
              pointerColor: chartConfig.lineColor,
              radius: 6,
              activatePointersOnLongPress: false,
              pointerLabelWidth: 0,
              pointerLabelHeight: 0,
              pointerVanishDelay: 2_000,
            }}
            disableScroll
          />
        </>
      ) : (
        <Text style={styles.status}>Not enough data for this range</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: {
    ...dashboardPanelContainer,
  },
  header: {
    ...dashboardPanelHeaderRow,
    marginBottom: 6,
    paddingBottom: 4,
  },
  title: {
    ...dashboardSectionTitleText,
  },
  rangeDelta: {
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  rangeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 10,
  },
  rangeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: theme.borderStrong,
    backgroundColor: theme.accentMutedBgAlt,
  },
  rangeBtnActive: {
    borderColor: theme.accentBorderStrong,
  },
  rangeBtnText: {
    color: theme.textSubtle,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  rangeBtnTextActive: {
    color: theme.accent,
  },
  status: {
    color: theme.textMuted,
    fontSize: 11,
    fontFamily: "monospace",
    paddingVertical: 24,
    textAlign: "center",
  },
  pointerSlot: {
    minHeight: 36,
    marginBottom: 6,
    justifyContent: "center",
  },
  pointerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: theme.card,
    borderRadius: theme.radiusCard,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignSelf: "flex-start",
  },
  pointerBarPlaceholder: {
    height: 32,
  },
  pointerPrice: {
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
    color: theme.textPrimary,
  },
  pointerTime: {
    fontSize: 10,
    color: theme.textMuted,
    fontFamily: "monospace",
  },
});

export default memo(AssetPriceChart);

import React, { memo, useEffect, useRef, type FC } from "react";
import { View, Text, StyleSheet } from "react-native";
import { LineChart } from "react-native-gifted-charts";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { theme } from "../../utils/theme";
import {
  LABEL_COLOR,
  NEGATIVE_COLOR,
  POSITIVE_COLOR,
  PNL_CHART_POINTER_BAR_HIDE_DELAY_MS,
  PNL_POINTER_SLOT_HEIGHT,
  PNL_POINTER_SLOT_MARGIN_BOTTOM,
  Y_AXIS_WIDTH,
} from "./constants";
import { formatEpochPointerLabel } from "./formatting";
import type { GiftedLineChartConfig, PnlChartDataPoint } from "./types";

interface PnlLineChartSectionProps {
  visibleData: PnlChartDataPoint[];
  chartWidth: number;
  chartConfig: GiftedLineChartConfig;
  chartLineColor: string;
  pointerIdx: number;
  /** LineChart reports pointer position via opaque props blob. */
  onPointerProps: (p: any) => void;
}

const FADE_IN_MS = 200;
/** Shorter than gifted-charts hide delay so the pill eases out before the scrub line clears. */
const FADE_OUT_MS = Math.min(
  320,
  Math.max(180, PNL_CHART_POINTER_BAR_HIDE_DELAY_MS - 240),
);

const PnlLineChartSection: FC<PnlLineChartSectionProps> = ({
  visibleData,
  chartWidth,
  chartConfig,
  chartLineColor,
  pointerIdx,
  onPointerProps,
}) => {
  const visuallyActive =
    visibleData.length > 0 &&
    pointerIdx >= 0 &&
    pointerIdx < visibleData.length;

  const lastCommittedIdxRef = useRef(-1);

  useEffect(() => {
    if (visuallyActive) {
      lastCommittedIdxRef.current = pointerIdx;
    }
  }, [visuallyActive, pointerIdx]);

  useEffect(() => {
    const len = visibleData.length;
    if (len === 0 || lastCommittedIdxRef.current >= len) {
      lastCommittedIdxRef.current = -1;
    }
  }, [visibleData.length]);

  const fadeTarget = visuallyActive ? 1 : 0;
  const opacitySv = useSharedValue(fadeTarget);

  useEffect(() => {
    opacitySv.value = withTiming(fadeTarget, {
      duration: fadeTarget > 0 ? FADE_IN_MS : FADE_OUT_MS,
      easing:
        fadeTarget > 0 ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
    });
  }, [fadeTarget, opacitySv]);

  const fadeStyle = useAnimatedStyle(() => ({
    opacity: opacitySv.value,
  }));

  const displayIdx = visuallyActive ? pointerIdx : lastCommittedIdxRef.current;

  const point =
    displayIdx >= 0 && displayIdx < visibleData.length
      ? visibleData[displayIdx]
      : null;

  /** Invisible placeholders keep row layout without leaking fake values to accessibility. */
  const placeholderWide = "\u2007";

  return (
    <>
      <View style={styles.pointerSlot}>
        <Animated.View
          accessible={visuallyActive}
          accessibilityElementsHidden={!visuallyActive}
          style={[styles.pointerBar, fadeStyle]}
        >
          {point ? (
            <>
              <Text
                style={[
                  styles.pointerPnl,
                  {
                    color:
                      point.cumulativePnl >= 0
                        ? POSITIVE_COLOR
                        : NEGATIVE_COLOR,
                  },
                ]}
              >
                {point.cumulativePnl >= 0 ? "+" : ""}$
                {point.cumulativePnl.toFixed(2)}
              </Text>
              <Text style={styles.pointerTime}>
                {formatEpochPointerLabel(point.epochMs)}
              </Text>
            </>
          ) : (
            <>
              <Text
                style={styles.pointerPlaceholder}
                importantForAccessibility="no"
              >
                {placeholderWide}
              </Text>
              <Text
                style={styles.pointerPlaceholder}
                importantForAccessibility="no"
              >
                {placeholderWide}
              </Text>
            </>
          )}
        </Animated.View>
      </View>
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
          getPointerProps={onPointerProps}
          pointerConfig={{
            pointerStripWidth: 0,
            pointerColor: chartLineColor,
            radius: 6,
            activatePointersOnLongPress: false,
            pointerLabelWidth: 0,
            pointerLabelHeight: 0,
            pointerVanishDelay: PNL_CHART_POINTER_BAR_HIDE_DELAY_MS,
          }}
          disableScroll
        />
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  chartWrap: {
    overflow: "visible",
  },
  pointerSlot: {
    height: PNL_POINTER_SLOT_HEIGHT,
    justifyContent: "center",
    marginBottom: PNL_POINTER_SLOT_MARGIN_BOTTOM,
    overflow: "visible",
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
    minHeight: Math.ceil(13 * 1.25),
    width: 230,
    justifyContent: "center",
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
  pointerPlaceholder: {
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
    opacity: 0,
  },
});

export default memo(PnlLineChartSection);

import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { LineChart } from "react-native-gifted-charts";
import { theme } from "../../utils/theme";
import {
  LABEL_COLOR,
  NEGATIVE_COLOR,
  POSITIVE_COLOR,
  PNL_CHART_POINTER_BAR_HIDE_DELAY_MS,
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

const PnlLineChartSection: FC<PnlLineChartSectionProps> = ({
  visibleData,
  chartWidth,
  chartConfig,
  chartLineColor,
  pointerIdx,
  onPointerProps,
}) => (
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

const styles = StyleSheet.create({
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

export default memo(PnlLineChartSection);

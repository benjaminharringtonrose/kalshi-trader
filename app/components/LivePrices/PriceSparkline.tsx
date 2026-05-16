import React, { memo, useMemo, type FC } from "react";
import { View, StyleSheet } from "react-native";
import Svg, { Polyline } from "react-native-svg";
import { theme } from "../../utils/theme";
import { PRICE_SPARKLINE_PAD, PRICE_SPARKLINE_SIZE } from "./constants";

export type PriceSparklineProps = {
  /** Spot closes, oldest → newest (~30m). */
  prices: number[];
};

function buildPolylinePoints(
  prices: number[],
  size: number,
  pad: number,
): string {
  if (prices.length < 2 || size <= pad * 2) return "";
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = max - min || Math.max(Math.abs(max) * 0.0001, 1e-8);
  const inner = size - pad * 2;
  return prices
    .map((p, i) => {
      const x = pad + (i / (prices.length - 1)) * inner;
      const y = pad + (1 - (p - min) / span) * inner;
      return `${x},${y}`;
    })
    .join(" ");
}

const PriceSparkline: FC<PriceSparklineProps> = ({ prices }) => {
  const points = useMemo(
    () =>
      buildPolylinePoints(prices, PRICE_SPARKLINE_SIZE, PRICE_SPARKLINE_PAD),
    [prices],
  );

  const lineColor = useMemo(() => {
    if (prices.length < 2) return theme.textMuted;
    const delta = prices[prices.length - 1]! - prices[0]!;
    if (delta === 0) return theme.textMuted;
    return delta > 0 ? theme.success : theme.error;
  }, [prices]);

  if (points.length === 0) {
    return <View style={styles.host} />;
  }

  return (
    <View
      style={styles.host}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <Svg width={PRICE_SPARKLINE_SIZE} height={PRICE_SPARKLINE_SIZE}>
        <Polyline
          points={points}
          fill="none"
          stroke={lineColor}
          strokeWidth={1.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  host: {
    width: PRICE_SPARKLINE_SIZE,
    height: PRICE_SPARKLINE_SIZE,
    flexShrink: 0,
    overflow: "hidden",
  },
});

export default memo(PriceSparkline);

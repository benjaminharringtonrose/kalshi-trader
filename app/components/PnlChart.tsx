import React from "react";
import { View, Text, StyleSheet, Dimensions } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import Svg, { Polyline, Line } from "react-native-svg";

export default function PnlChart() {
  const trades = useSelector((s: RootState) => s.trades.trades);

  const settled = trades
    .filter((t) => t.status === "settled" && t.pnl !== null && t.settledAt)
    .sort((a, b) => (a.settledAt! > b.settledAt! ? 1 : -1));

  if (settled.length < 2) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>CUMULATIVE P&L</Text>
        <Text style={styles.placeholder}>Need 2+ settled trades</Text>
      </View>
    );
  }

  let cumulative = 0;
  const points = settled.map((t) => {
    cumulative += t.pnl!;
    return cumulative;
  });

  const width = Math.min(Dimensions.get("window").width - 60, 500);
  const height = 120;
  const padding = 10;
  const chartW = width - padding * 2;
  const chartH = height - padding * 2;

  const minVal = Math.min(0, ...points);
  const maxVal = Math.max(0, ...points);
  const range = maxVal - minVal || 1;

  const coords = points
    .map((v, i) => {
      const x = padding + (i / (points.length - 1)) * chartW;
      const y = padding + chartH - ((v - minVal) / range) * chartH;
      return `${x},${y}`;
    })
    .join(" ");

  const zeroY = padding + chartH - ((0 - minVal) / range) * chartH;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>CUMULATIVE P&L</Text>
      <Svg width={width} height={height}>
        <Line
          x1={padding}
          y1={zeroY}
          x2={width - padding}
          y2={zeroY}
          stroke="#374151"
          strokeWidth="1"
          strokeDasharray="4,4"
        />
        <Polyline
          points={coords}
          fill="none"
          stroke="#10b981"
          strokeWidth="2"
        />
      </Svg>
      <Text style={styles.total}>
        Total: ${cumulative.toFixed(2)}
      </Text>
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
  title: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  placeholder: {
    color: "#6b7280",
    fontSize: 12,
    fontFamily: "monospace",
  },
  total: {
    color: "#10b981",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 6,
    fontFamily: "monospace",
  },
});

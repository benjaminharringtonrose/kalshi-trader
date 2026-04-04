import React, { useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import Svg, {
  Polyline,
  Line as SvgLine,
  Text as SvgText,
  Circle,
  Rect,
} from "react-native-svg";

interface DataPoint {
  time: string;
  cumulativePnl: number;
}

function buildPnlSeries(
  trades: RootState["trades"]["trades"],
): DataPoint[] {
  const settled = trades
    .filter((t) => t.status === "settled" && t.pnl !== null && t.settledAt)
    .sort(
      (a, b) =>
        new Date(a.settledAt!).getTime() - new Date(b.settledAt!).getTime(),
    );

  let cumulative = 0;
  return settled.map((t) => {
    cumulative += t.pnl!;
    return {
      time: new Date(t.settledAt!).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      cumulativePnl: Math.round(cumulative * 100) / 100,
    };
  });
}

const PADDING = { top: 16, right: 12, bottom: 28, left: 48 };
const GRID_COLOR = "#1f2937";
const AXIS_COLOR = "#374151";
const LABEL_COLOR = "#6b7280";
const POSITIVE_COLOR = "#10b981";
const NEGATIVE_COLOR = "#ef4444";
const ZERO_LINE_COLOR = "#4b5563";

function niceStep(range: number, targetTicks: number): number {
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

export default function PnlChart() {
  const trades = useSelector((s: RootState) => s.trades.trades);
  const data = useMemo(() => buildPnlSeries(trades), [trades]);

  const { width: windowWidth } = useWindowDimensions();
  const svgWidth = Math.min(windowWidth - 40, 600);
  const svgHeight = 200;

  const chartW = svgWidth - PADDING.left - PADDING.right;
  const chartH = svgHeight - PADDING.top - PADDING.bottom;

  if (data.length < 2) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>CUMULATIVE P&amp;L</Text>
        <View style={styles.emptyBox}>
          <Text style={styles.placeholder}>
            Need 2+ settled trades
          </Text>
        </View>
      </View>
    );
  }

  const values = data.map((d) => d.cumulativePnl);
  const rawMin = Math.min(0, ...values);
  const rawMax = Math.max(0, ...values);
  const range = rawMax - rawMin || 1;
  const pad = range * 0.1;
  const yMin = rawMin - pad;
  const yMax = rawMax + pad;
  const yRange = yMax - yMin;

  const step = niceStep(yRange, 4);
  const tickStart = Math.ceil(yMin / step) * step;
  const yTicks: number[] = [];
  for (let v = tickStart; v <= yMax; v += step) {
    yTicks.push(Math.round(v * 100) / 100);
  }

  const toX = (i: number) =>
    PADDING.left + (i / (data.length - 1)) * chartW;
  const toY = (v: number) =>
    PADDING.top + chartH - ((v - yMin) / yRange) * chartH;

  const coords = data
    .map((d, i) => `${toX(i)},${toY(d.cumulativePnl)}`)
    .join(" ");

  const zeroY = toY(0);
  const lastPnl = data[data.length - 1].cumulativePnl;
  const lineColor = lastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR;

  const maxXLabels = Math.floor(chartW / 52);
  const xLabelStep = Math.max(1, Math.ceil(data.length / maxXLabels));

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>CUMULATIVE P&amp;L</Text>
        <Text
          style={[
            styles.totalValue,
            { color: lastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR },
          ]}
        >
          {lastPnl >= 0 ? "+" : ""}${lastPnl.toFixed(2)}
        </Text>
      </View>

      <Svg width={svgWidth} height={svgHeight}>
        {/* Horizontal grid lines */}
        {yTicks.map((v) => (
          <SvgLine
            key={`grid-${v}`}
            x1={PADDING.left}
            y1={toY(v)}
            x2={svgWidth - PADDING.right}
            y2={toY(v)}
            stroke={GRID_COLOR}
            strokeWidth={1}
          />
        ))}

        {/* Zero reference line */}
        <SvgLine
          x1={PADDING.left}
          y1={zeroY}
          x2={svgWidth - PADDING.right}
          y2={zeroY}
          stroke={ZERO_LINE_COLOR}
          strokeWidth={1}
          strokeDasharray="4,4"
        />

        {/* Y-axis line */}
        <SvgLine
          x1={PADDING.left}
          y1={PADDING.top}
          x2={PADDING.left}
          y2={svgHeight - PADDING.bottom}
          stroke={AXIS_COLOR}
          strokeWidth={1}
        />

        {/* X-axis line */}
        <SvgLine
          x1={PADDING.left}
          y1={svgHeight - PADDING.bottom}
          x2={svgWidth - PADDING.right}
          y2={svgHeight - PADDING.bottom}
          stroke={AXIS_COLOR}
          strokeWidth={1}
        />

        {/* Y-axis labels */}
        {yTicks.map((v) => (
          <SvgText
            key={`ylabel-${v}`}
            x={PADDING.left - 6}
            y={toY(v) + 3}
            textAnchor="end"
            fontSize={10}
            fill={LABEL_COLOR}
            fontFamily="monospace"
          >
            ${v.toFixed(v % 1 === 0 ? 0 : 2)}
          </SvgText>
        ))}

        {/* X-axis labels */}
        {data.map((d, i) =>
          i % xLabelStep === 0 || i === data.length - 1 ? (
            <SvgText
              key={`xlabel-${i}`}
              x={toX(i)}
              y={svgHeight - PADDING.bottom + 14}
              textAnchor="middle"
              fontSize={9}
              fill={LABEL_COLOR}
              fontFamily="monospace"
            >
              {d.time}
            </SvgText>
          ) : null,
        )}

        {/* Data line */}
        <Polyline
          points={coords}
          fill="none"
          stroke={lineColor}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* End-point dot */}
        <Circle
          cx={toX(data.length - 1)}
          cy={toY(lastPnl)}
          r={3.5}
          fill={lineColor}
        />
      </Svg>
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
});

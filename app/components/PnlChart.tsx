import React, { useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { useSelector } from "react-redux";
import Svg, {
  Line as SvgLine,
  Path,
  Circle,
  Text as SvgText,
  Defs,
  LinearGradient,
  Stop,
} from "react-native-svg";
import type { RootState } from "../store/store";

interface DataPoint {
  time: string;
  cumulativePnl: number;
}

/** Must match `risk.ts` `maybeResetDailyLoss` (UTC calendar day). */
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

  const points: DataPoint[] = [
    { time: "00:00:00Z", cumulativePnl: 0 },
  ];
  let cumulative = 0;
  for (const t of settled) {
    cumulative += t.pnl!;
    const iso = t.settledAt!;
    const utcHms =
      iso.length >= 19 ? iso.slice(11, 19) : new Date(iso).toISOString().slice(11, 19);
    points.push({
      time: `${utcHms}Z`,
      cumulativePnl: Math.round(cumulative * 100) / 100,
    });
  }
  return points;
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

const LABEL_COLOR = "#6b7280";
const POSITIVE_COLOR = "#10b981";
const NEGATIVE_COLOR = "#ef4444";
const ZERO_LINE_COLOR = "#4b5563";
const GRID_COLOR = "#1f2937";
const AXIS_COLOR = "#374151";

const PADDING = { top: 16, right: 12, bottom: 28, left: 48 };
const SVG_HEIGHT = 200;

export default function PnlChart() {
  const trades = useSelector((s: RootState) => s.trades.trades);
  const data = useMemo(() => buildTodayPnlSeries(trades), [trades]);
  const allTimeTotal = useMemo(() => sumAllTimeSettledPnl(trades), [trades]);

  const { width: windowWidth } = useWindowDimensions();
  const svgWidth = Math.min(windowWidth - 40, 600);

  const chartW = svgWidth - PADDING.left - PADDING.right;
  const chartH = SVG_HEIGHT - PADDING.top - PADDING.bottom;

  const lastPnl = data.length > 0 ? data[data.length - 1]!.cumulativePnl : 0;
  const lineColor = lastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR;

  const layout = useMemo(() => {
    if (data.length < 2) {
      const noopY = () => PADDING.top + chartH / 2;
      const noopX = () => PADDING.left;
      return {
        yMin: 0,
        yMax: 1,
        yRange: 1,
        toY: noopY,
        toX: noopX,
        zeroY: PADDING.top + chartH / 2,
        lineD: "",
        areaD: "",
        linePts: [] as { x: number; y: number }[],
        yTicks: [0],
        xLabelStep: 1,
      };
    }

    const values = data.map((d) => d.cumulativePnl);
    const vMinData = Math.min(...values);
    const vMaxData = Math.max(...values);
    const rawMin = Math.min(0, vMinData);
    const rawMax = Math.max(0, vMaxData);
    const span = rawMax - rawMin || 1;
    const pad = span * 0.12;
    const yMin = rawMin - pad;
    const yMax = rawMax + pad;
    const yRange = yMax - yMin || 1;

    const toY = (v: number) =>
      PADDING.top + ((yMax - v) / yRange) * chartH;
    const toX = (i: number) =>
      PADDING.left + (i / Math.max(1, data.length - 1)) * chartW;

    const zeroY = toY(0);
    const linePts = data.map((d, i) => ({ x: toX(i), y: toY(d.cumulativePnl) }));
    const lineD = linePts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x},${p.y}`)
      .join(" ");

    const first = linePts[0]!;
    const last = linePts[linePts.length - 1]!;
    const areaD = `${lineD} L ${last.x},${zeroY} L ${first.x},${zeroY} Z`;

    const step = niceStep(yRange, 5);
    const tickStart = Math.ceil(yMin / step) * step;
    const yTicks: number[] = [];
    for (let v = tickStart; v <= yMax + step * 0.001; v += step) {
      yTicks.push(Math.round(v * 100) / 100);
    }

    const maxXLabels = Math.floor(chartW / 56);
    const xLabelStep = Math.max(1, Math.ceil(data.length / maxXLabels));

    return {
      yMin,
      yMax,
      yRange,
      toY,
      toX,
      zeroY,
      lineD,
      areaD,
      linePts,
      yTicks,
      xLabelStep,
    };
  }, [data, chartW, chartH]);

  if (data.length < 2) {
    return (
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>P&amp;L TODAY (UTC)</Text>
          <Text style={[styles.totalValue, { color: LABEL_COLOR }]}>$0.00</Text>
        </View>
        <Text style={styles.subtitle}>
          All-time settled: {allTimeTotal >= 0 ? "+" : ""}${allTimeTotal.toFixed(2)}
        </Text>
        <View style={styles.emptyBox}>
          <Text style={styles.placeholder}>
            No settlements yet today (UTC)
          </Text>
        </View>
      </View>
    );
  }

  const { zeroY, lineD, areaD, linePts, yTicks, xLabelStep, toY } = layout;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>P&amp;L TODAY (UTC)</Text>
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
        All-time settled: {allTimeTotal >= 0 ? "+" : ""}${allTimeTotal.toFixed(2)}
      </Text>

      <Svg width={svgWidth} height={SVG_HEIGHT}>
        <Defs>
          <LinearGradient id="pnlFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={lineColor} stopOpacity={0.25} />
            <Stop offset="1" stopColor={lineColor} stopOpacity={0.04} />
          </LinearGradient>
        </Defs>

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

        <SvgLine
          x1={PADDING.left}
          y1={zeroY}
          x2={svgWidth - PADDING.right}
          y2={zeroY}
          stroke={ZERO_LINE_COLOR}
          strokeWidth={1}
          strokeDasharray="4,4"
        />

        <SvgLine
          x1={PADDING.left}
          y1={PADDING.top}
          x2={PADDING.left}
          y2={SVG_HEIGHT - PADDING.bottom}
          stroke={AXIS_COLOR}
          strokeWidth={1}
        />
        <SvgLine
          x1={PADDING.left}
          y1={SVG_HEIGHT - PADDING.bottom}
          x2={svgWidth - PADDING.right}
          y2={SVG_HEIGHT - PADDING.bottom}
          stroke={AXIS_COLOR}
          strokeWidth={1}
        />

        {yTicks.map((v) => (
          <SvgText
            key={`ylab-${v}`}
            x={PADDING.left - 6}
            y={toY(v) + 3}
            textAnchor="end"
            fontSize={10}
            fill={LABEL_COLOR}
            fontFamily="monospace"
          >
            {v >= 0 ? "+" : ""}${v.toFixed(v % 1 === 0 ? 0 : 2)}
          </SvgText>
        ))}

        {data.map((d, i) =>
          i % xLabelStep === 0 || i === data.length - 1 ? (
            <SvgText
              key={`xlab-${i}`}
              x={layout.toX(i)}
              y={SVG_HEIGHT - PADDING.bottom + 14}
              textAnchor="middle"
              fontSize={9}
              fill={LABEL_COLOR}
              fontFamily="monospace"
            >
              {d.time}
            </SvgText>
          ) : null,
        )}

        <Path d={areaD} fill="url(#pnlFill)" />
        <Path
          d={lineD}
          fill="none"
          stroke={lineColor}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <Circle
          cx={linePts[linePts.length - 1]!.x}
          cy={linePts[linePts.length - 1]!.y}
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
});

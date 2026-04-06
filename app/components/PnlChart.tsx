import React, { useMemo, useState, useCallback, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  type LayoutChangeEvent,
  type GestureResponderEvent,
  type NativeTouchEvent,
} from "react-native";
import { useSelector } from "react-redux";
import Svg, { Line as SvgLine, Path, Circle, Text as SvgText } from "react-native-svg";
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

/**
 * Extract a sub-range from the full day series, prepending a synthetic start
 * point so the line begins at the correct cumulative P&L.
 */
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

function thinYTicksByPixelGap(
  ticks: number[],
  toY: (v: number) => number,
  minGapPx: number,
): number[] {
  if (ticks.length === 0) return ticks;
  const seen = new Set<number>();
  const unique: number[] = [];
  for (const v of ticks) {
    const k = Math.round(v * 100) / 100;
    if (seen.has(k)) continue;
    seen.add(k);
    unique.push(v);
  }
  const withY = unique.map((v) => ({ v, y: toY(v) }));
  withY.sort((a, b) => a.y - b.y);
  const out: number[] = [];
  let lastY = -Infinity;
  for (const { v, y } of withY) {
    if (out.length === 0 || y - lastY >= minGapPx) {
      out.push(v);
      lastY = y;
    }
  }
  return out.length > 0 ? out : [unique[0]!];
}

function formatEpochLocal(epochMs: number): string {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Pick the largest "round" interval that doesn't exceed maxLabels ticks. */
function chooseTimeTickInterval(rangeMs: number, maxLabels: number): number {
  const intervals = [
    60_000,
    2 * 60_000,
    5 * 60_000,
    10 * 60_000,
    15 * 60_000,
    30 * 60_000,
    3_600_000,
    2 * 3_600_000,
    3 * 3_600_000,
    6 * 3_600_000,
  ];
  for (const interval of intervals) {
    if (rangeMs / interval <= maxLabels) return interval;
  }
  return intervals[intervals.length - 1]!;
}

const LABEL_COLOR = "#6b7280";
const POSITIVE_COLOR = "#10b981";
const NEGATIVE_COLOR = "#ef4444";
const AREA_FILL_POSITIVE = "rgba(16, 185, 129, 0.22)";
const AREA_FILL_NEGATIVE = "rgba(239, 68, 68, 0.22)";
const ZERO_LINE_COLOR = "#4b5563";
const GRID_COLOR = "#1f2937";
const AXIS_COLOR = "#374151";

const PADDING = { top: 16, right: 12, bottom: 28, left: 48 };
const Y_LABEL_MIN_PX = 22;
const SVG_HEIGHT = 200;
const HINT_BUBBLE_W = 118;

interface ChartHint {
  pnl: number;
  timeLabel: string;
  px: number;
  py: number;
}

interface LineSegment {
  d: string;
  color: string;
}

/**
 * Fritsch–Carlson monotone cubic: compute dy/dx tangent slopes for each point.
 * Guarantees no new extrema between data points (no overshoots).
 */
function computeMonotoneTangents(pts: { x: number; y: number }[]): number[] {
  const n = pts.length;
  if (n < 2) return new Array(n).fill(0) as number[];

  const delta: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1]!.x - pts[i]!.x;
    delta.push(Math.abs(dx) < 1e-12 ? 0 : (pts[i + 1]!.y - pts[i]!.y) / dx);
  }

  const m: number[] = new Array(n).fill(0) as number[];
  m[0] = delta[0]!;
  m[n - 1] = delta[n - 2]!;
  for (let i = 1; i < n - 1; i++) {
    if (delta[i - 1]! * delta[i]! <= 0) {
      m[i] = 0;
    } else {
      m[i] = (delta[i - 1]! + delta[i]!) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(delta[i]!) < 1e-12) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const alpha = m[i]! / delta[i]!;
    const beta = m[i + 1]! / delta[i]!;
    const s = alpha * alpha + beta * beta;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      m[i] = tau * alpha * delta[i]!;
      m[i + 1] = tau * beta * delta[i]!;
    }
  }

  return m;
}

function monotoneCubicD(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  m0: number,
  m1: number,
): string {
  const dx = p1.x - p0.x;
  const cp1x = p0.x + dx / 3;
  const cp1y = p0.y + m0 * dx / 3;
  const cp2x = p1.x - dx / 3;
  const cp2y = p1.y - m1 * dx / 3;
  return `C ${cp1x} ${cp1y} ${cp2x} ${cp2y} ${p1.x} ${p1.y}`;
}

function buildSignedLineSegments(
  data: DataPoint[],
  linePts: { x: number; y: number }[],
  tangents: number[],
  zeroY: number,
): LineSegment[] {
  const n = data.length;
  const segs: LineSegment[] = [];
  for (let i = 0; i < n - 1; i++) {
    const v0 = data[i]!.cumulativePnl;
    const v1 = data[i + 1]!.cumulativePnl;
    const p0 = linePts[i]!;
    const p1 = linePts[i + 1]!;
    const neg0 = v0 < 0;
    const neg1 = v1 < 0;

    if (neg0 === neg1) {
      const curve = monotoneCubicD(p0, p1, tangents[i]!, tangents[i + 1]!);
      const d = `M ${p0.x},${p0.y} ${curve}`;
      segs.push({
        d,
        color: neg0 ? NEGATIVE_COLOR : POSITIVE_COLOR,
      });
      continue;
    }

    const denom = v0 - v1;
    const t =
      Math.abs(denom) < 1e-12 ? 0.5 : Math.max(0, Math.min(1, v0 / denom));
    const xc = p0.x + t * (p1.x - p0.x);
    const c0 = neg0 ? NEGATIVE_COLOR : POSITIVE_COLOR;
    const c1 = neg1 ? NEGATIVE_COLOR : POSITIVE_COLOR;
    segs.push({ d: `M ${p0.x},${p0.y} L ${xc},${zeroY}`, color: c0 });
    segs.push({ d: `M ${xc},${zeroY} L ${p1.x},${p1.y}`, color: c1 });
  }
  return segs;
}

interface AreaPatch {
  d: string;
  fill: string;
}

function buildSignedAreaPatches(
  data: DataPoint[],
  linePts: { x: number; y: number }[],
  tangents: number[],
  zeroY: number,
): AreaPatch[] {
  const n = data.length;
  const patches: AreaPatch[] = [];

  const trap = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    fill: string,
  ) => {
    patches.push({
      d: `M ${x0},${y0} L ${x1},${y1} L ${x1},${zeroY} L ${x0},${zeroY} Z`,
      fill,
    });
  };

  for (let i = 0; i < n - 1; i++) {
    const v0 = data[i]!.cumulativePnl;
    const v1 = data[i + 1]!.cumulativePnl;
    const p0 = linePts[i]!;
    const p1 = linePts[i + 1]!;
    const neg0 = v0 < 0;
    const neg1 = v1 < 0;

    if (neg0 === neg1) {
      const curve = monotoneCubicD(p0, p1, tangents[i]!, tangents[i + 1]!);
      const fill = neg0 ? AREA_FILL_NEGATIVE : AREA_FILL_POSITIVE;
      patches.push({
        d: `M ${p0.x},${p0.y} ${curve} L ${p1.x},${zeroY} L ${p0.x},${zeroY} Z`,
        fill,
      });
      continue;
    }

    const denom = v0 - v1;
    const t =
      Math.abs(denom) < 1e-12 ? 0.5 : Math.max(0, Math.min(1, v0 / denom));
    const xc = p0.x + t * (p1.x - p0.x);

    if (neg0) {
      trap(p0.x, p0.y, xc, zeroY, AREA_FILL_NEGATIVE);
      trap(xc, zeroY, p1.x, p1.y, AREA_FILL_POSITIVE);
    } else {
      trap(p0.x, p0.y, xc, zeroY, AREA_FILL_POSITIVE);
      trap(xc, zeroY, p1.x, p1.y, AREA_FILL_NEGATIVE);
    }
  }
  return patches;
}

function resolvePointerToChartLocal(
  nativeEvent: NativeTouchEvent,
  measureTarget: React.ElementRef<typeof View> | null,
  done: (x: number, y: number) => void,
): void {
  const pageX = nativeEvent.pageX;
  const pageY = nativeEvent.pageY;

  const fallback = () => {
    const lx = nativeEvent.locationX;
    const ly = nativeEvent.locationY;
    if (typeof lx === "number" && typeof ly === "number") {
      done(lx, ly);
      return;
    }
    const d = nativeEvent as unknown as { offsetX?: number; offsetY?: number };
    if (typeof d.offsetX === "number" && typeof d.offsetY === "number") {
      done(d.offsetX, d.offsetY);
    }
  };

  if (
    measureTarget != null &&
    typeof pageX === "number" &&
    typeof pageY === "number"
  ) {
    measureTarget.measureInWindow((wx, wy) => {
      const x = pageX - wx;
      const y = pageY - wy;
      if (Number.isFinite(x) && Number.isFinite(y)) {
        done(x, y);
      } else {
        fallback();
      }
    });
    return;
  }

  fallback();
}

export default function PnlChart() {
  const chartHitAreaRef = useRef<React.ElementRef<typeof View>>(null);
  const trades = useSelector((s: RootState) => s.trades.trades);
  const fullData = useMemo(() => buildTodayPnlSeries(trades), [trades]);
  const allTimeTotal = useMemo(() => sumAllTimeSettledPnl(trades), [trades]);
  const [selectedRange, setSelectedRange] = useState<TimeRange>("6h");
  const [hint, setHint] = useState<ChartHint | null>(null);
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

  useEffect(() => {
    setHint(null);
  }, [visibleData]);

  const svgWidth = containerWidth > 0 ? containerWidth - 26 : 300;
  const padLeft =
    svgWidth <= 360 ? Math.max(PADDING.left, 56) : PADDING.left;

  const chartW = svgWidth - padLeft - PADDING.right;
  const chartH = SVG_HEIGHT - PADDING.top - PADDING.bottom;

  const lastPnl = fullData.length > 0 ? fullData[fullData.length - 1]!.cumulativePnl : 0;
  const visibleLastPnl =
    visibleData.length > 0
      ? visibleData[visibleData.length - 1]!.cumulativePnl
      : lastPnl;
  const dotColor = visibleLastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR;

  const layout = useMemo(() => {
    if (visibleData.length < 2) {
      const noopY = () => PADDING.top + chartH / 2;
      const noopX = () => padLeft;
      return {
        toY: noopY,
        toX: noopX,
        tMin: 0,
        tRange: 1,
        zeroY: PADDING.top + chartH / 2,
        linePts: [] as { x: number; y: number }[],
        lineSegments: [] as LineSegment[],
        areaPatches: [] as AreaPatch[],
        yTicks: [0],
        xTicks: [] as number[],
      };
    }

    const values = visibleData.map((d) => d.cumulativePnl);
    const vMinData = Math.min(...values);
    const vMaxData = Math.max(...values);
    const rawMin = Math.min(0, vMinData);
    const rawMax = Math.max(0, vMaxData);
    const span = rawMax - rawMin || 1;
    const pad = span * 0.12;
    const yMin = rawMin - pad;
    const yMax = rawMax + pad;
    const yRange = yMax - yMin || 1;

    const rangeCfg = TIME_RANGES.find((r) => r.key === selectedRange)!;
    let tMin: number;
    let tMax: number;
    if (rangeCfg.ms != null) {
      tMax = Date.now();
      tMin = tMax - rangeCfg.ms;
    } else {
      tMin = visibleData[0]!.epochMs;
      tMax = Math.max(
        visibleData[visibleData.length - 1]!.epochMs,
        Date.now(),
      );
    }
    const tRange = tMax - tMin || 1;

    const toY = (v: number) =>
      PADDING.top + ((yMax - v) / yRange) * chartH;
    const toX = (epochMs: number) =>
      padLeft + ((epochMs - tMin) / tRange) * chartW;

    const zeroY = toY(0);
    const linePts = visibleData.map((d) => ({
      x: toX(d.epochMs),
      y: toY(d.cumulativePnl),
    }));
    const tangents = computeMonotoneTangents(linePts);
    const lineSegments = buildSignedLineSegments(visibleData, linePts, tangents, zeroY);
    const areaPatches = buildSignedAreaPatches(visibleData, linePts, tangents, zeroY);

    const targetTicks = Math.max(4, Math.min(6, Math.floor(chartH / 30)));
    const step = niceStep(yRange, targetTicks);
    const tickStart = Math.ceil(yMin / step) * step;
    const yTicksRaw: number[] = [];
    for (let v = tickStart; v <= yMax + step * 0.001; v += step) {
      yTicksRaw.push(Math.round(v * 100) / 100);
    }
    const yTicks = thinYTicksByPixelGap(yTicksRaw, toY, Y_LABEL_MIN_PX);

    const maxXLabels = Math.floor(chartW / 72);
    const tickInterval = chooseTimeTickInterval(tRange, maxXLabels);
    const xTickStart = Math.ceil(tMin / tickInterval) * tickInterval;
    const xTicks: number[] = [];
    for (let t = xTickStart; t <= tMax + tickInterval * 0.001; t += tickInterval) {
      xTicks.push(t);
    }

    return {
      toY,
      toX,
      tMin,
      tRange,
      zeroY,
      linePts,
      lineSegments,
      areaPatches,
      yTicks,
      xTicks,
    };
  }, [visibleData, chartW, chartH, padLeft, selectedRange]);

  const onChartPress = useCallback(
    (e: GestureResponderEvent) => {
      if (visibleData.length < 2 || chartW <= 0) return;
      resolvePointerToChartLocal(
        e.nativeEvent,
        chartHitAreaRef.current,
        (x, y) => {
          const left = padLeft;
          const right = svgWidth - PADDING.right;
          const top = PADDING.top;
          const bottom = SVG_HEIGHT - PADDING.bottom;
          if (x < left || x > right || y < top || y > bottom) {
            setHint(null);
            return;
          }
          const n = visibleData.length;
          const frac = (x - left) / chartW;
          const epochAtX = layout.tMin + frac * layout.tRange;

          let i0 = 0;
          for (let i = 0; i < n - 1; i++) {
            if (visibleData[i + 1]!.epochMs >= epochAtX) {
              i0 = i;
              break;
            }
            i0 = i;
          }
          const i1 = Math.min(i0 + 1, n - 1);
          const p0 = visibleData[i0]!;
          const p1 = visibleData[i1]!;
          const segRange = p1.epochMs - p0.epochMs;
          const t = segRange > 0 ? (epochAtX - p0.epochMs) / segRange : 0;
          const clampedT = Math.max(0, Math.min(1, t));
          const pnl =
            p0.cumulativePnl * (1 - clampedT) + p1.cumulativePnl * clampedT;
          const interpEpoch = p0.epochMs + clampedT * segRange;
          const px = layout.toX(interpEpoch);
          const py = layout.toY(pnl);
          const nearestPt = clampedT < 0.5 ? p0 : p1;
          const timeLabel = formatEpochLocal(nearestPt.epochMs);
          setHint({ pnl, timeLabel, px, py });
        },
      );
    },
    [visibleData, chartW, svgWidth, layout, padLeft],
  );

  const hasAnyData = fullData.length >= 2;

  if (!hasAnyData) {
    return (
      <View style={styles.container} onLayout={onContainerLayout}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>P&amp;L TODAY</Text>
          <Text style={[styles.totalValue, { color: LABEL_COLOR }]}>$0.00</Text>
        </View>
        <Text style={styles.subtitle}>
          All-time settled: {allTimeTotal >= 0 ? "+" : ""}${allTimeTotal.toFixed(2)}
        </Text>
        <View style={styles.emptyBox}>
          <Text style={styles.placeholder}>
            No settlements yet today
          </Text>
        </View>
      </View>
    );
  }

  const showEmptyWindow = visibleData.length < 2;
  const { zeroY, linePts, lineSegments, areaPatches, yTicks, xTicks, toY, toX } =
    layout;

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
        All-time settled: {allTimeTotal >= 0 ? "+" : ""}${allTimeTotal.toFixed(2)}
      </Text>
      <Text style={styles.tapHint}>Tap chart for P&amp;L at a point · tap outside plot to clear</Text>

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
        <View
          ref={chartHitAreaRef}
          collapsable={false}
          style={[
            styles.chartWrap,
            { width: svgWidth, height: SVG_HEIGHT },
          ]}
        >
          <Svg
            width={svgWidth}
            height={SVG_HEIGHT}
            style={{ pointerEvents: "none" }}
          >
          {yTicks.map((v, yi) => (
            <SvgLine
              key={`grid-${yi}-${v}`}
              x1={padLeft}
              y1={toY(v)}
              x2={svgWidth - PADDING.right}
              y2={toY(v)}
              stroke={GRID_COLOR}
              strokeWidth={1}
            />
          ))}

          <SvgLine
            x1={padLeft}
            y1={zeroY}
            x2={svgWidth - PADDING.right}
            y2={zeroY}
            stroke={ZERO_LINE_COLOR}
            strokeWidth={1}
            strokeDasharray="4,4"
          />

          <SvgLine
            x1={padLeft}
            y1={PADDING.top}
            x2={padLeft}
            y2={SVG_HEIGHT - PADDING.bottom}
            stroke={AXIS_COLOR}
            strokeWidth={1}
          />
          <SvgLine
            x1={padLeft}
            y1={SVG_HEIGHT - PADDING.bottom}
            x2={svgWidth - PADDING.right}
            y2={SVG_HEIGHT - PADDING.bottom}
            stroke={AXIS_COLOR}
            strokeWidth={1}
          />

          {yTicks.map((v, yi) => (
            <SvgText
              key={`ylab-${yi}-${v}`}
              x={padLeft - 8}
              y={toY(v) + 3}
              textAnchor="end"
              fontSize={10}
              fill={LABEL_COLOR}
              fontFamily="monospace"
            >
              {v >= 0 ? "+" : ""}${v.toFixed(v % 1 === 0 ? 0 : 2)}
            </SvgText>
          ))}

          {xTicks.map((epochMs, i) => (
            <SvgText
              key={`xlab-${i}`}
              x={toX(epochMs)}
              y={SVG_HEIGHT - PADDING.bottom + 14}
              textAnchor="middle"
              fontSize={9}
              fill={LABEL_COLOR}
              fontFamily="monospace"
            >
              {formatEpochLocal(epochMs)}
            </SvgText>
          ))}

          {areaPatches.map((patch, idx) => (
            <Path key={`area-${idx}`} d={patch.d} fill={patch.fill} />
          ))}
          {lineSegments.map((seg, idx) => (
            <Path
              key={`ln-${idx}`}
              d={seg.d}
              fill="none"
              stroke={seg.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          <Circle
            cx={linePts[linePts.length - 1]!.x}
            cy={linePts[linePts.length - 1]!.y}
            r={3.5}
            fill={dotColor}
          />

          {hint ? (
            <>
              <SvgLine
                x1={hint.px}
                y1={PADDING.top}
                x2={hint.px}
                y2={SVG_HEIGHT - PADDING.bottom}
                stroke="#9ca3af"
                strokeWidth={1}
                strokeDasharray="4,4"
              />
              <Circle
                cx={hint.px}
                cy={hint.py}
                r={5}
                fill="#1f2937"
                stroke={hint.pnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR}
                strokeWidth={2}
              />
            </>
          ) : null}
          </Svg>

          <Pressable
            onPress={onChartPress}
            style={styles.chartTouchLayer}
            accessibilityLabel="P and L chart, tap for value at position"
          />

          {hint ? (
            <View
              style={[
                styles.hintBubble,
                {
                  width: HINT_BUBBLE_W,
                  left: Math.max(
                    6,
                    Math.min(
                      svgWidth - HINT_BUBBLE_W - 6,
                      hint.px - HINT_BUBBLE_W / 2,
                    ),
                  ),
                  top: Math.max(6, hint.py - 52),
                  pointerEvents: "none",
                },
              ]}
            >
              <Text
                style={[
                  styles.hintPnl,
                  { color: hint.pnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR },
                ]}
              >
                {hint.pnl >= 0 ? "+" : ""}${hint.pnl.toFixed(2)}
              </Text>
              <Text style={styles.hintTime}>{hint.timeLabel}</Text>
            </View>
          ) : null}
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
  tapHint: {
    color: "#6b7280",
    fontSize: 9,
    fontFamily: "monospace",
    marginBottom: 6,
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
    position: "relative",
    alignSelf: "center",
  },
  chartTouchLayer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1,
  },
  hintBubble: {
    position: "absolute",
    zIndex: 2,
    backgroundColor: "#1f2937",
    borderWidth: 1,
    borderColor: "#374151",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  hintPnl: {
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
    textAlign: "center",
  },
  hintTime: {
    fontSize: 10,
    color: "#9ca3af",
    fontFamily: "monospace",
    textAlign: "center",
    marginTop: 2,
  },
});

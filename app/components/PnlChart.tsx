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

  const firstIso = settled[0]!.settledAt!;
  const firstHms =
    firstIso.length >= 19
      ? firstIso.slice(11, 19)
      : new Date(firstIso).toISOString().slice(11, 19);

  const points: DataPoint[] = [
    { time: `${firstHms}Z`, cumulativePnl: 0 },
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

/** Drop ticks that would stack on screen (same value or &lt; minGap px apart). */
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

function formatTimeLocal(utcTimeStr: string): string {
  const today = currentUtcDatePrefix();
  const d = new Date(`${today}T${utcTimeStr.replace("Z", "")}Z`);
  if (Number.isNaN(d.getTime())) return utcTimeStr;
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const LABEL_COLOR = "#6b7280";
const POSITIVE_COLOR = "#10b981";
const NEGATIVE_COLOR = "#ef4444";
/** Area fill under line to $0 — matches line colors, semi-transparent */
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
  timeHint: string;
  px: number;
  py: number;
}

interface LineSegment {
  d: string;
  color: string;
}

/** Catmull–Rom segment pStart→pEnd as one SVG cubic (pPrev/pNext are neighbors for tangents). */
function catmullRomToCubicD(
  pPrev: { x: number; y: number },
  pStart: { x: number; y: number },
  pEnd: { x: number; y: number },
  pNext: { x: number; y: number },
): string {
  const cp1x = pStart.x + (pEnd.x - pPrev.x) / 6;
  const cp1y = pStart.y + (pEnd.y - pPrev.y) / 6;
  const cp2x = pEnd.x - (pNext.x - pStart.x) / 6;
  const cp2y = pEnd.y - (pNext.y - pStart.y) / 6;
  return `C ${cp1x} ${cp1y} ${cp2x} ${cp2y} ${pEnd.x} ${pEnd.y}`;
}

/** Green while ≥ $0, red while &lt; $0; smooth curves when sign is constant; linear split at $0. */
function buildSignedLineSegments(
  data: DataPoint[],
  linePts: { x: number; y: number }[],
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
      const pPrev = linePts[Math.max(0, i - 1)]!;
      const pNext = linePts[Math.min(n - 1, i + 2)]!;
      const d = `M ${p0.x},${p0.y} ${catmullRomToCubicD(pPrev, p0, p1, pNext)}`;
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

/** Closed path: smooth top edge (curve) then down to y = $0. */
function buildSignedAreaPatches(
  data: DataPoint[],
  linePts: { x: number; y: number }[],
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
      const pPrev = linePts[Math.max(0, i - 1)]!;
      const pNext = linePts[Math.min(n - 1, i + 2)]!;
      const curve = catmullRomToCubicD(pPrev, p0, p1, pNext);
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

/**
 * Local (x, y) inside `measureTarget` for the pointer. `locationX/Y` on Pressable
 * is wrong on some platforms (notably web); `pageX/pageY` + measureInWindow matches
 * the SVG coordinate system when the target view matches the chart size.
 */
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
  const data = useMemo(() => buildTodayPnlSeries(trades), [trades]);
  const allTimeTotal = useMemo(() => sumAllTimeSettledPnl(trades), [trades]);
  const [hint, setHint] = useState<ChartHint | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  const onContainerLayout = useCallback((e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  }, []);

  useEffect(() => {
    setHint(null);
  }, [data]);

  const svgWidth = Math.max(containerWidth - 24, 200);
  const padLeft =
    svgWidth <= 360 ? Math.max(PADDING.left, 56) : PADDING.left;

  const chartW = svgWidth - padLeft - PADDING.right;
  const chartH = SVG_HEIGHT - PADDING.top - PADDING.bottom;

  const lastPnl = data.length > 0 ? data[data.length - 1]!.cumulativePnl : 0;
  const lineColor = lastPnl >= 0 ? POSITIVE_COLOR : NEGATIVE_COLOR;

  const layout = useMemo(() => {
    if (data.length < 2) {
      const noopY = () => PADDING.top + chartH / 2;
      const noopX = () => padLeft;
      return {
        yMin: 0,
        yMax: 1,
        yRange: 1,
        toY: noopY,
        toX: noopX,
        zeroY: PADDING.top + chartH / 2,
        linePts: [] as { x: number; y: number }[],
        lineSegments: [] as LineSegment[],
        areaPatches: [] as AreaPatch[],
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
      padLeft + (i / Math.max(1, data.length - 1)) * chartW;

    const zeroY = toY(0);
    const linePts = data.map((d, i) => ({ x: toX(i), y: toY(d.cumulativePnl) }));
    const lineSegments = buildSignedLineSegments(data, linePts, zeroY);
    const areaPatches = buildSignedAreaPatches(data, linePts, zeroY);

    const targetTicks = Math.max(4, Math.min(6, Math.floor(chartH / 30)));
    const step = niceStep(yRange, targetTicks);
    const tickStart = Math.ceil(yMin / step) * step;
    const yTicksRaw: number[] = [];
    for (let v = tickStart; v <= yMax + step * 0.001; v += step) {
      yTicksRaw.push(Math.round(v * 100) / 100);
    }
    const yTicks = thinYTicksByPixelGap(yTicksRaw, toY, Y_LABEL_MIN_PX);

    const maxXLabels = Math.floor(chartW / 72);
    const xLabelStep = Math.max(1, Math.ceil(data.length / maxXLabels));

    return {
      yMin,
      yMax,
      yRange,
      toY,
      toX,
      zeroY,
      linePts,
      lineSegments,
      areaPatches,
      yTicks,
      xLabelStep,
    };
  }, [data, chartW, chartH, padLeft]);

  const onChartPress = useCallback(
    (e: GestureResponderEvent) => {
      if (data.length < 2 || chartW <= 0) return;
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
          const n = data.length;
          const t = (x - left) / chartW;
          let f = t * (n - 1);
          if (!Number.isFinite(f)) f = 0;
          f = Math.max(0, Math.min(n - 1, f));
          const i0 = Math.floor(f);
          const i1 = Math.min(i0 + 1, n - 1);
          const p0 = data[i0];
          const p1 = data[i1];
          if (p0 == null || p1 == null) return;
          const frac = f - i0;
          const pnl =
            p0.cumulativePnl * (1 - frac) + p1.cumulativePnl * frac;
          const px = left + (f / Math.max(1, n - 1)) * chartW;
          const py = layout.toY(pnl);
          const timeHint = frac < 0.5 ? p0.time : p1.time;
          setHint({ pnl, timeHint, px, py });
        },
      );
    },
    [data, chartW, svgWidth, layout, padLeft],
  );

  if (containerWidth === 0 || data.length < 2) {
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

  const { zeroY, linePts, lineSegments, areaPatches, yTicks, xLabelStep, toY } =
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

        {data.map((d, i) => {
          const isStep = i % xLabelStep === 0;
          const isLast = i === data.length - 1;
          if (!isStep && !isLast) return null;
          const prevStepIdx = Math.floor((data.length - 1) / xLabelStep) * xLabelStep;
          if (isLast && !isStep && data.length - prevStepIdx < xLabelStep * 0.6) return null;
          return (
            <SvgText
              key={`xlab-${i}`}
              x={layout.toX(i)}
              y={SVG_HEIGHT - PADDING.bottom + 14}
              textAnchor="middle"
              fontSize={9}
              fill={LABEL_COLOR}
              fontFamily="monospace"
            >
              {formatTimeLocal(d.time)}
            </SvgText>
          );
        })}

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
          fill={lineColor}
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
            <Text style={styles.hintTime}>{formatTimeLocal(hint.timeHint)}</Text>
          </View>
        ) : null}
      </View>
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

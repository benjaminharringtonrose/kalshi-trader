import { theme } from "../../utils/theme";
import { niceStep } from "../PnlChart/formatting";
import { ASSET_CHART_HEIGHT } from "./constants";
import type { AssetPricePoint } from "./types";

export const ASSET_CHART_POSITIVE = theme.success;
export const ASSET_CHART_NEGATIVE = theme.error;
export const ASSET_CHART_LABEL = theme.textSubtle;

export function computeAssetPriceChartConfig(
  points: AssetPricePoint[],
  chartWidth: number,
) {
  if (points.length < 2) {
    return {
      chartData: [] as { value: number; label: string; date: string }[],
      maxValue: 1,
      minValue: 0,
      step: 1,
      sections: 4,
      stepHeight: Math.floor(ASSET_CHART_HEIGHT / 4),
      spacing: 30,
      lineColor: ASSET_CHART_POSITIVE,
    };
  }

  const values = points.map((p) => p.price);
  const dataMin = Math.min(...values);
  const dataMax = Math.max(...values);
  const pad = Math.max((dataMax - dataMin) * 0.06, dataMax * 0.0005, 0.01);
  const minValue = dataMin - pad;
  const maxValue = dataMax + pad;
  const range = maxValue - minValue;
  const step = niceStep(range, 4);
  const maxVal = Math.max(
    step,
    Math.ceil((maxValue - minValue + step * 0.05) / step) * step,
  );
  const sections = Math.max(1, Math.round(maxVal / step));
  const stepH = Math.max(15, Math.floor(ASSET_CHART_HEIGHT / sections));
  const dataLength = points.length;
  const spacing = dataLength > 1 ? chartWidth / (dataLength - 1) : 30;

  const lineColor =
    values[values.length - 1]! >= values[0]!
      ? ASSET_CHART_POSITIVE
      : ASSET_CHART_NEGATIVE;

  const chartData = points.map((p) => ({
    value: p.price - minValue,
    label: "",
    labelTextStyle: {
      color: ASSET_CHART_LABEL,
      fontSize: 9,
      fontFamily: "monospace" as const,
    },
    date: formatChartPointerDate(p.epochMs),
    epochMs: p.epochMs,
    price: p.price,
  }));

  return {
    chartData,
    maxValue: maxVal,
    minValue,
    step,
    sections,
    stepHeight: stepH,
    spacing,
    lineColor,
  };
}

function formatChartPointerDate(epochMs: number): string {
  const d = new Date(epochMs);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatAssetPrice(value: number, symbol: string): string {
  const abs = Math.abs(value);
  if (symbol === "DOGE" || abs < 1) return value.toFixed(4);
  if (abs < 100) return value.toFixed(2);
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

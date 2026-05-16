export type TimeRange = "1d" | "3d" | "7d" | "15d" | "30d" | "all";

export interface PnlChartDataPoint {
  time: string;
  epochMs: number;
  cumulativePnl: number;
}

/** Output of {@link computeGiftedLineChartConfig} for `react-native-gifted-charts` LineChart. */
export interface GiftedLineChartConfig {
  chartData: any[];
  maxValue: number;
  mostNeg: number;
  step: number;
  sections: number;
  sectionsBelow: number;
  stepHeight: number;
  spacing: number;
}

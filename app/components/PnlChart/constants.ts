import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";
import type { TimeRange } from "./types";

export const MS_HOUR = 3_600_000;
export const MS_DAY = 24 * MS_HOUR;

/** Wall clock refresh so rolling windows advance while the dashboard stays open. */
export const PNL_CHART_NOW_TICK_MS = 60_000;

/** Gifted Charts zeros `pointerX` after touch ends — delay before the pointer bar hides. */
export const PNL_CHART_POINTER_BAR_HIDE_DELAY_MS = 2_000;

/** Vertical space reserved for the scrub tooltip (`PnlLineChartSection` + skeleton). */
export const PNL_POINTER_SLOT_HEIGHT =
  StyleSheet.hairlineWidth * 2 + 6 * 2 + Math.ceil(13 * 1.35);

export const PNL_POINTER_SLOT_MARGIN_BOTTOM = 6;

export const CHART_HEIGHT = 180;
export const Y_AXIS_WIDTH = 50;

export const POSITIVE_COLOR = theme.success;
export const NEGATIVE_COLOR = theme.error;
export const LABEL_COLOR = theme.textSubtle;

export const TIME_RANGES: {
  key: TimeRange;
  label: string;
  ms: number | null;
}[] = [
  { key: "1d", label: "1D", ms: 24 * MS_HOUR },
  { key: "3d", label: "3D", ms: 3 * MS_DAY },
  { key: "7d", label: "7D", ms: 7 * MS_DAY },
  { key: "15d", label: "15D", ms: 15 * MS_DAY },
  { key: "30d", label: "30D", ms: 30 * MS_DAY },
  { key: "all", label: "ALL", ms: null },
];

import { StyleSheet } from "react-native";
import { theme } from "../utils/theme";

/** Layout breakpoint: P&L + risk side-by-side, signal + alerts side-by-side. */
export const DASHBOARD_WIDE_MIN_WIDTH = 768;

/** Vertical space between major dashboard blocks (matches prior `gap` / `gapTop`). */
export const DASHBOARD_SECTION_GAP = 12;

/** Horizontal space between columns in multi-column rows. */
export const DASHBOARD_COLUMN_SPACER = 12;

/**
 * Outer chrome for stacked cards on the home dashboard — matches SignalFeed / AlertFeed /
 * TradeBlotter (hairline + borderDivider).
 */
export const dashboardPanelContainer = {
  backgroundColor: theme.panel,
  padding: 12,
  borderRadius: theme.radiusPanel,
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: theme.borderDivider,
} as const;

/** Full-width underline under a panel’s primary title row. */
export const dashboardPanelHeaderRow = {
  flexDirection: "row" as const,
  justifyContent: "space-between" as const,
  alignItems: "center" as const,
  marginBottom: 10,
  paddingBottom: 8,
  // borderBottomWidth: StyleSheet.hairlineWidth,
  // borderBottomColor: theme.border,
};

/** Typography for panel headings (STATS, Risk, Live prices, …). */
export const dashboardSectionTitleText = {
  color: theme.textSubtle,
  fontSize: 10,
  fontWeight: "600" as const,
  letterSpacing: 1.6,
  fontFamily: "monospace",
  textTransform: "uppercase" as const,
};

/** Divider block under a lone section title (no header row sibling). */
export const dashboardSectionHeader = {
  marginBottom: 10,
  paddingBottom: 8,
  // borderBottomWidth: StyleSheet.hairlineWidth,
  // borderBottomColor: theme.border,
};

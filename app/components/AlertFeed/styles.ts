import { StyleSheet } from "react-native";
import {
  dashboardPanelContainer,
  dashboardPanelHeaderRow,
  dashboardSectionTitleText,
} from "../../constants/dashboardChrome";
import { theme } from "../../utils/theme";

export const styles = StyleSheet.create({
  container: {
    ...dashboardPanelContainer,
    maxHeight: 320,
  },
  headerRow: {
    ...dashboardPanelHeaderRow,
  },
  title: {
    ...dashboardSectionTitleText,
  },
  sectionBlock: {
    gap: 6,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionLabel: {
    color: theme.textFaint,
    fontSize: 9,
    fontWeight: "600",
    letterSpacing: 1.1,
    fontFamily: "monospace",
    textTransform: "uppercase",
  },
  countPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: theme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  countPillText: {
    color: theme.textMuted,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
    fontVariant: ["tabular-nums"],
  },
  listShell: {
    backgroundColor: theme.cardInset,
    borderRadius: theme.radiusCard,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    overflow: "hidden",
  },
  listScroll: {
    maxHeight: 236,
  },
  scrollContent: {
    paddingVertical: 2,
  },
  placeholderBlock: {
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  placeholderText: {
    color: theme.textFaint,
    fontSize: 11,
    fontFamily: "monospace",
    fontStyle: "italic",
  },
  alertRow: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingVertical: 8,
    paddingHorizontal: 10,
    paddingLeft: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.borderDivider,
    gap: 10,
  },
  alertRowLast: {
    borderBottomWidth: 0,
  },
  railSlot: {
    width: 5,
    alignItems: "center",
    paddingTop: 3,
  },
  severityRail: {
    alignSelf: "stretch",
    width: 3,
    minHeight: 24,
    borderRadius: 2,
    opacity: 0.65,
  },
  alertBody: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  severityBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: theme.cardSubtle,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.borderDivider,
  },
  severityBadgeText: {
    fontSize: 8,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 0.7,
  },
  timestamp: {
    color: theme.textFaint,
    fontSize: 10,
    fontFamily: "monospace",
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  message: {
    color: theme.textSecondary,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 15,
  },
});

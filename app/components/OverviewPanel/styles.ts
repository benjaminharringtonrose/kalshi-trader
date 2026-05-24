import { StyleSheet } from "react-native";
import {
  dashboardPanelContainer,
  dashboardSectionHeader,
  dashboardSectionTitleText,
} from "../../constants/dashboardChrome";
import { theme } from "../../utils/theme";

export const styles = StyleSheet.create({
  container: {
    ...dashboardPanelContainer,
  },
  sectionHeader: {
    ...dashboardSectionHeader,
  },
  sectionTitle: {
    ...dashboardSectionTitleText,
  },
  balance: {
    color: theme.textPrimary,
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 4,
    fontFamily: "monospace",
  },
  netPnl: {
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 10,
    fontFamily: "monospace",
  },
  gaugeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
    gap: 8,
  },
  gaugeLabel: {
    color: theme.textMuted,
    fontSize: 11,
    width: 50,
    fontFamily: "monospace",
  },
  barBg: {
    flex: 1,
    height: 8,
    backgroundColor: theme.progressTrack,
    borderRadius: 4,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 4,
  },
  gaugeValue: {
    color: theme.textMuted,
    fontSize: 11,
    width: 60,
    textAlign: "right",
    fontFamily: "monospace",
  },
  statsCard: {
    marginTop: 12,
    backgroundColor: theme.card,
    padding: 10,
    borderRadius: theme.radiusCard,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  statsCardCompact: {
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  statsRow: {
    flexDirection: "row",
    paddingTop: 6,
    gap: 16,
    flexWrap: "nowrap",
    justifyContent: "space-between",
  },
  statsRowCompact: {
    gap: 2,
    paddingTop: 4,
  },
  stat: {
    flex: 1,
    alignItems: "center",
    minWidth: 0,
  },
  statValue: {
    color: theme.textPrimary,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  statValueCompact: {
    fontSize: 11,
  },
  statLabel: {
    color: theme.textSubtle,
    fontSize: 9,
    marginTop: 2,
    fontFamily: "monospace",
    textAlign: "center",
  },
  statLabelCompact: {
    fontSize: 8,
    marginTop: 1,
  },
});

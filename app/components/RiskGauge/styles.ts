import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

export const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.panel,
    padding: 12,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.border,
  },
  title: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  placeholder: {
    color: theme.textSubtle,
    fontSize: 12,
    fontFamily: "monospace",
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
});

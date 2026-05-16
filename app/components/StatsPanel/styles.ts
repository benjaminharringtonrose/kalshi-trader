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
  card: {
    backgroundColor: theme.card,
    padding: 10,
    borderRadius: theme.radiusCard,
    borderWidth: 1,
    borderColor: theme.border,
  },
  cardCompact: {
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  strategyName: {
    color: theme.textPrimary,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  description: {
    color: theme.textSubtle,
    fontSize: 11,
    marginTop: 6,
    lineHeight: 16,
    fontFamily: "monospace",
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

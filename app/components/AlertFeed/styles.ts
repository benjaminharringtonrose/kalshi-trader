import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

export const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.panel,
    padding: 12,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.border,
    maxHeight: 320,
  },
  title: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  scrollArea: {
    maxHeight: 260,
  },
  alertRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 3,
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 4,
  },
  timestamp: {
    color: theme.textSubtle,
    fontSize: 10,
    fontFamily: "monospace",
    minWidth: 65,
  },
  message: {
    color: theme.textSecondary,
    fontSize: 11,
    flex: 1,
    fontFamily: "monospace",
  },
  empty: {
    color: theme.textSubtle,
    fontSize: 11,
    fontFamily: "monospace",
  },
});

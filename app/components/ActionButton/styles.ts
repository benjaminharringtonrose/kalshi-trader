import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

export const styles = StyleSheet.create({
  btn: {
    backgroundColor: theme.accentMutedBgAlt,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderColor: theme.accentBorderStrong,
    minWidth: 100,
    alignItems: "center",
    justifyContent: "center",
  },
  btnIconOnly: {
    minWidth: 16,
    borderWidth: 0,
  },
  btnInactive: {
    opacity: 0.5,
    borderWidth: 0,
  },
  btnText: {
    color: theme.accent,
    fontSize: 9,
    lineHeight: 13,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  iconLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
});

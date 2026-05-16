import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

export const styles = StyleSheet.create({
  btn: {
    backgroundColor: theme.accentMutedBg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    minWidth: 100,
    alignItems: "center",
    justifyContent: "center",
  },
  btnIconOnly: {
    minWidth: 16,
  },
  btnInactive: {
    opacity: 0.5,
  },
  btnText: {
    color: theme.accentBright,
    fontSize: 9,
    lineHeight: 13,
    fontWeight: "600",
    fontFamily: "monospace",
  },
});

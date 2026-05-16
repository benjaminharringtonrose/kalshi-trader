import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

export const styles = StyleSheet.create({
  container: {
    position: "relative",
    overflow: "hidden",
    alignSelf: "flex-start",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  slot: {
    overflow: "hidden",
    justifyContent: "flex-start",
  },
  digitText: {
    color: theme.textPrimary,
    fontSize: 20,
    fontWeight: "700",
    fontFamily: "monospace",
    includeFontPadding: false,
    textAlignVertical: "center",
  },
});

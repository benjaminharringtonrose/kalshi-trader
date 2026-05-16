import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

/** Shared horizontal row skeleton (flex + gap + width) — header + trade rows align. */
export const tradeBlotterRowSkeleton = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    gap: 8,
  },
  headerRow: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: theme.cardInset,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.borderStrong,
  },
});

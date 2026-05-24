import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";
import { dashboardSectionTitleText } from "@/constants/dashboardChrome";

export const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 12,
    backgroundColor: theme.panel,
    borderRadius: theme.radiusPanel,
    padding: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  label: {
    flex: 1,
    ...dashboardSectionTitleText,
  },
});

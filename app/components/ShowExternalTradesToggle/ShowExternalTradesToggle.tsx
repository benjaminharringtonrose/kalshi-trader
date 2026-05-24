import React, { memo, type FC } from "react";
import { View, Text, StyleSheet } from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { setShowExternalTrades } from "../../store/uiSlice";
import { selectShowExternalTrades } from "../../store/selectors";
import { theme } from "../../utils/theme";
import ToggleSwitch from "../ToggleSwitch/ToggleSwitch";
import { dashboardSectionTitleText } from "@/constants/dashboardChrome";

const ShowExternalTradesToggle: FC = () => {
  const dispatch = useDispatch();
  const showExternalTrades = useSelector(selectShowExternalTrades);

  return (
    <View style={styles.row}>
      <Text style={styles.label}>SHOW EXTERNAL TRADES</Text>
      <ToggleSwitch
        value={showExternalTrades}
        onValueChange={(next) => dispatch(setShowExternalTrades(next))}
        accessibilityLabel="SHOW EXTERNAL TRADES"
      />
    </View>
  );
};

const styles = StyleSheet.create({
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

export default memo(ShowExternalTradesToggle);

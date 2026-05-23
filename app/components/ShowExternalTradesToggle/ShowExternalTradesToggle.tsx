import React, { memo, type FC } from "react";
import { View, Text, StyleSheet } from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { setShowExternalTrades } from "../../store/uiSlice";
import { selectShowExternalTrades } from "../../store/selectors";
import { theme } from "../../utils/theme";
import ToggleSwitch from "../ToggleSwitch/ToggleSwitch";

const ShowExternalTradesToggle: FC = () => {
  const dispatch = useDispatch();
  const showExternalTrades = useSelector(selectShowExternalTrades);

  return (
    <View style={styles.row}>
      <Text style={styles.label}>Show external trades</Text>
      <ToggleSwitch
        value={showExternalTrades}
        onValueChange={(next) => dispatch(setShowExternalTrades(next))}
        accessibilityLabel="Show external trades"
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
    paddingHorizontal: 2,
  },
  label: {
    flex: 1,
    color: theme.textMuted,
    fontSize: 12,
    fontFamily: "monospace",
  },
});

export default memo(ShowExternalTradesToggle);

import React, { useCallback, type FC } from "react";
import { View, Text } from "react-native";
import { useDispatch } from "react-redux";
import { useAppSelector } from "../../store/store";
import { setShowExternalTrades } from "../../store/uiSlice";
import {
  selectRecentTradesHydrated,
  selectShowExternalTrades,
} from "../../store/selectors";
import ToggleSwitch from "../ToggleSwitch/ToggleSwitch";
import ShowExternalTradesToggleSkeleton from "./ShowExternalTradesToggleSkeleton";
import { styles } from "./styles";

const ShowExternalTradesToggle: FC = () => {
  const dispatch = useDispatch();
  const showExternalTrades = useAppSelector(selectShowExternalTrades);
  const tradesHydrated = useAppSelector(selectRecentTradesHydrated);

  const onToggleExternalTrades = useCallback(
    (next: boolean) => dispatch(setShowExternalTrades(next)),
    [dispatch],
  );

  if (!tradesHydrated) {
    return <ShowExternalTradesToggleSkeleton />;
  }

  return (
    <View style={styles.row}>
      <Text style={styles.label}>SHOW EXTERNAL TRADES</Text>
      <ToggleSwitch
        value={showExternalTrades}
        onValueChange={onToggleExternalTrades}
        accessibilityLabel="SHOW EXTERNAL TRADES"
      />
    </View>
  );
};

export default ShowExternalTradesToggle;

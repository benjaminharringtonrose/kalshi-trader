import React, { memo, type FC } from "react";
import { View, StyleSheet } from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import { theme } from "../../utils/theme";

const TRACK_OFF = theme.border;

export interface ToggleSwitchProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
}

const ToggleSwitch: FC<ToggleSwitchProps> = ({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}) => (
  <HapticPressable
    style={[
      styles.track,
      value && styles.trackOn,
      disabled && styles.disabled,
    ]}
    onPress={() => onValueChange(!value)}
    disabled={disabled}
    accessibilityRole="switch"
    accessibilityState={{ checked: value, disabled }}
    accessibilityLabel={accessibilityLabel}
  >
    <View style={[styles.thumb, value && styles.thumbOn]} />
  </HapticPressable>
);

const styles = StyleSheet.create({
  track: {
    width: 34,
    height: 18,
    borderRadius: 9,
    backgroundColor: TRACK_OFF,
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  trackOn: {
    backgroundColor: theme.success,
  },
  thumb: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: theme.textMuted,
  },
  thumbOn: {
    alignSelf: "flex-end",
    backgroundColor: theme.textWhite,
  },
  disabled: {
    opacity: 0.45,
  },
});

export default memo(ToggleSwitch);

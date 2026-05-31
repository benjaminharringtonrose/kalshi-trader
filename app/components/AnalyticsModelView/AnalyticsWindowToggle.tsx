import React, { memo } from "react";
import { View, Text } from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import {
  ANALYTICS_WINDOW_OPTIONS,
  type AnalyticsWindow,
} from "./analyticsWindow";
import { styles } from "./styles";

interface AnalyticsWindowToggleProps {
  window: AnalyticsWindow;
  onWindowChange: (window: AnalyticsWindow) => void;
}

export const AnalyticsWindowToggle = memo(function AnalyticsWindowToggle({
  window,
  onWindowChange,
}: AnalyticsWindowToggleProps) {
  return (
    <View style={styles.rankByRow}>
      <Text style={styles.rankByLabel}>Window</Text>
      <View style={styles.rankChips}>
        {ANALYTICS_WINDOW_OPTIONS.map(({ key, label }) => (
          <HapticPressable
            key={key}
            onPress={() => onWindowChange(key)}
            style={[styles.rankChip, window === key && styles.rankChipActive]}
          >
            <Text
              style={[
                styles.rankChipText,
                window === key && styles.rankChipTextActive,
              ]}
            >
              {label}
            </Text>
          </HapticPressable>
        ))}
      </View>
    </View>
  );
});

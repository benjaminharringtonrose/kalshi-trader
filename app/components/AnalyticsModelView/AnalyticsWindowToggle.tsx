import React, { memo } from "react";
import { View, Text } from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import type { AnalyticsWindow } from "./analyticsWindow";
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
        <HapticPressable
          onPress={() => onWindowChange("allTime")}
          style={[
            styles.rankChip,
            window === "allTime" && styles.rankChipActive,
          ]}
        >
          <Text
            style={[
              styles.rankChipText,
              window === "allTime" && styles.rankChipTextActive,
            ]}
          >
            All time
          </Text>
        </HapticPressable>
        <HapticPressable
          onPress={() => onWindowChange("last14")}
          style={[
            styles.rankChip,
            window === "last14" && styles.rankChipActive,
          ]}
        >
          <Text
            style={[
              styles.rankChipText,
              window === "last14" && styles.rankChipTextActive,
            ]}
          >
            Last 14 days
          </Text>
        </HapticPressable>
      </View>
    </View>
  );
});

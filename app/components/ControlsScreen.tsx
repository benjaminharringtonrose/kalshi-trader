import React from "react";
import { View, StyleSheet } from "react-native";
import ControlsDashboard from "./ControlsDashboard/ControlsDashboard";

/**
 * Controls tab body: chrome wrapper + `ControlsDashboard` (all edit/save logic lives there).
 * Scroll + sticky title live in `ControlsTabScreen` (`TabScreenWithStickyHeader`).
 */
export default function ControlsScreen() {
  return (
    <View style={styles.shell}>
      <ControlsDashboard />
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    marginTop: 8,
    flex: 1,
  },
});

import React from "react";
import { Text, View, StyleSheet } from "react-native";
import TabScreenWithStickyHeader, {
  tabScreenLargeHeaderStyle,
} from "../components/TabScreenWithStickyHeader/TabScreenWithStickyHeader";
import ControlsDashboard from "@/components/ControlsDashboard/ControlsDashboard";

export default function ControlsTabScreen() {
  return (
    <TabScreenWithStickyHeader
      stickyTitle="CONTROLS"
      contentContainerStyle={{ flexGrow: 1 }}
    >
      <Text style={tabScreenLargeHeaderStyle}>CONTROLS</Text>
      return (
      <View style={styles.shell}>
        <ControlsDashboard />
      </View>
      );
    </TabScreenWithStickyHeader>
  );
}

const styles = StyleSheet.create({
  shell: {
    marginTop: 8,
    flex: 1,
  },
});

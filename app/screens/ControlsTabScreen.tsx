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
      contentContainerStyle={styles.container}
    >
      <Text style={tabScreenLargeHeaderStyle}>CONTROLS</Text>
      <View style={styles.shell}>
        <ControlsDashboard />
      </View>
    </TabScreenWithStickyHeader>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
  },
  shell: {
    marginTop: 8,
    flex: 1,
  },
});

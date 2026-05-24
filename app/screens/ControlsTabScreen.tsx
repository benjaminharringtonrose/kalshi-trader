import React from "react";
import { View, StyleSheet } from "react-native";
import TabScreenScroll from "../components/TabScreenScroll/TabScreenScroll";
import ControlsDashboard from "@/components/ControlsDashboard/ControlsDashboard";

export default function ControlsTabScreen() {
  return (
    <TabScreenScroll title="CONTROLS" contentContainerStyle={styles.container}>
      <View style={styles.shell}>
        <ControlsDashboard />
      </View>
    </TabScreenScroll>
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

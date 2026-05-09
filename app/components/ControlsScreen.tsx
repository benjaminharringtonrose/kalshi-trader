import React from "react";
import { ScrollView, Text, StyleSheet } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import ControlsDashboard from "./ControlsDashboard/ControlsDashboard";

export default function ControlsScreen() {
  const tabBarHeight = useBottomTabBarHeight();

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: tabBarHeight + 28 },
      ]}
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.header}>CONTROLS</Text>
      <ControlsDashboard />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: "#030712",
  },
  content: {
    padding: 16,
    maxWidth: 1200,
    alignSelf: "center",
    width: "100%",
    flexGrow: 1,
  },
  header: {
    color: "#e5e7eb",
    fontSize: 20,
    fontWeight: "700",
    fontFamily: "monospace",
    marginBottom: 12,
    letterSpacing: 2,
  },
});

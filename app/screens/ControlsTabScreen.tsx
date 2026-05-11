import React from "react";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import ControlsScreen from "../components/ControlsScreen";

export default function ControlsTabScreen() {
  return (
    <SafeAreaView style={styles.safe}>
      <ControlsScreen />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#030712",
  },
});

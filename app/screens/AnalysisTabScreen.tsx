import React from "react";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import TradeAnalysisScreen from "../components/TradeAnalysisScreen";

export default function AnalysisTabScreen() {
  return (
    <SafeAreaView style={styles.safe}>
      <TradeAnalysisScreen />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#030712",
  },
});

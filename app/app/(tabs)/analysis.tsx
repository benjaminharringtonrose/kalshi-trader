import React from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import TradeAnalysisScreen from "../../components/TradeAnalysisScreen";

export default function Analysis() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#030712" }}>
      <TradeAnalysisScreen />
    </SafeAreaView>
  );
}

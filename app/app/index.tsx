import React from "react";
import { ScrollView, View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFirestoreSync } from "../hooks/useFirestoreSync";
import { useCoinbaseTicker } from "../hooks/useCoinbaseTicker";
import StatusBar from "../components/StatusBar";
import CryptoPrices from "../components/CryptoPrices";
import StrategyPanel from "../components/StrategyPanel";
import PnlChart from "../components/PnlChart";
import RiskGauge from "../components/RiskGauge";
import ControlsDashboard from "../components/ControlsDashboard";
import SignalFeed from "../components/SignalFeed";
import AlertFeed from "../components/AlertFeed";
import TradeBlotter from "../components/TradeBlotter";

export default function Dashboard() {
  useFirestoreSync();
  useCoinbaseTicker();
  const { width } = useWindowDimensions();
  const isWide = width >= 768;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Text style={styles.header}>KALSHI TRADER</Text>

        <StatusBar />

        <View style={styles.gap} />
        <StrategyPanel />

        <View style={styles.gap} />
        <View style={isWide ? styles.chartRiskRow : undefined}>
          <View style={isWide ? styles.chartColumnWide : undefined}>
            <PnlChart />
          </View>
          {isWide && <View style={styles.spacer} />}
          <View
            style={[
              isWide ? styles.riskColumnWide : undefined,
              !isWide && styles.gapTop,
            ]}
          >
            <RiskGauge />
          </View>
        </View>

        <View style={styles.gap} />
        <ControlsDashboard />

        <View style={styles.gap} />
        <CryptoPrices />

        <View style={styles.gap} />
        <TradeBlotter />

        <View style={styles.gap} />
        <View style={isWide ? styles.row : undefined}>
          <View style={isWide ? styles.flex1 : undefined}>
            <SignalFeed />
          </View>
          {isWide && <View style={styles.spacer} />}
          <View style={[isWide ? styles.flex1 : undefined, !isWide && styles.gapTop]}>
            <AlertFeed />
          </View>
        </View>

        <View style={styles.bottomPad} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#030712",
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 16,
    maxWidth: 1200,
    alignSelf: "center",
    width: "100%",
  },
  header: {
    color: "#e5e7eb",
    fontSize: 20,
    fontWeight: "700",
    fontFamily: "monospace",
    marginBottom: 12,
    letterSpacing: 2,
  },
  gap: {
    height: 12,
  },
  gapTop: {
    marginTop: 12,
  },
  row: {
    flexDirection: "row",
  },
  /** ScrollView rows need explicit width; risk column must not flex-shrink to 0 beside chart. */
  chartRiskRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    width: "100%",
  },
  chartColumnWide: {
    flex: 2,
    minWidth: 0,
  },
  riskColumnWide: {
    flex: 1,
    minWidth: 172,
    flexShrink: 0,
  },
  spacer: {
    width: 12,
  },
  flex1: {
    flex: 1,
  },
  flex2: {
    flex: 2,
  },
  bottomPad: {
    height: 40,
  },
});

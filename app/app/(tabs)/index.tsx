import React, { useMemo } from "react";
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSelector } from "react-redux";
import type { RootState } from "../../store/store";
import { useCoinbaseTicker } from "../../hooks/useCoinbaseTicker";
import { useFullHistoryTrades } from "../../hooks/useFullHistoryTrades";
import { buildAllTimePnlSeries } from "../../components/utils/pnlChart";
import StatusBar from "../../components/StatusBar";
import CryptoPrices from "../../components/CryptoPrices";
import StrategyPanel from "../../components/StrategyPanel";
import PnlChart from "../../components/PnlChart";
import RiskGauge from "../../components/RiskGauge";
import SignalFeed from "../../components/SignalFeed";
import AlertFeed from "../../components/AlertFeed";
import TradeBlotter from "../../components/TradeBlotter";

export default function Dashboard() {
  useCoinbaseTicker();
  const { width } = useWindowDimensions();
  const isWide = width >= 768;
  const tabBarHeight = useBottomTabBarHeight();

  const {
    datasetTrades,
    fullHistoryTrades,
    loading: fullHistoryLoading,
  } = useFullHistoryTrades();
  const connected = useSelector((s: RootState) => s.bot.connected);
  const status = useSelector((s: RootState) => s.bot.status);
  const cfg = useSelector((s: RootState) => s.bot.config);
  const risk = useSelector((s: RootState) => s.bot.risk);
  const recentTradesListenerHydrated = useSelector(
    (s: RootState) => s.trades.recentTradesListenerHydrated,
  );
  const isPaper =
    typeof status?.paperTradeOverride === "boolean"
      ? status.paperTradeOverride
      : (cfg?.paperTrade ?? true);
  const allTimePnlSeries = useMemo(
    () => buildAllTimePnlSeries(datasetTrades, isPaper),
    [datasetTrades, isPaper],
  );
  /** Firestore-backed home data + chart/history gate (see {@link PnlChart} `hasAnyData`). */
  const homeFirestoreReady =
    connected &&
    status !== null &&
    cfg !== null &&
    risk !== null &&
    recentTradesListenerHydrated;
  const chartAndHistoryReady =
    !fullHistoryLoading &&
    (allTimePnlSeries.length >= 2 || fullHistoryTrades !== null);
  const showStatusBarActions = homeFirestoreReady && chartAndHistoryReady;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabBarHeight + 28 },
        ]}
      >
        <Text style={styles.header}>KALSHI TRADER</Text>

        <StatusBar showActionButtons={showStatusBarActions} />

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
        <CryptoPrices />

        <View style={styles.gap} />
        <TradeBlotter />

        <View style={styles.gap} />
        <View style={isWide ? styles.row : undefined}>
          <View style={isWide ? styles.flex1 : undefined}>
            <SignalFeed />
          </View>
          {isWide && <View style={styles.spacer} />}
          <View
            style={[
              isWide ? styles.flex1 : undefined,
              !isWide && styles.gapTop,
            ]}
          >
            <AlertFeed />
          </View>
        </View>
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
    backgroundColor: "#030712",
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
});

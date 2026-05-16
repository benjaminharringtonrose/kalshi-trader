import React, { useMemo } from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotConnected,
  selectBotRisk,
  selectBotStatus,
  selectRecentTradesListenerHydrated,
} from "../store/selectors";
import { useCoinbaseTicker } from "../hooks/useCoinbaseTicker";
import { useFullHistoryTrades } from "../hooks/useFullHistoryTrades";
import { buildAllTimePnlSeries } from "../components/PnlChart/utils";
import StatusBar from "../components/StatusBar/StatusBar";
import CryptoPrices from "../components/CryptoPrices/CryptoPrices";
import StrategyPanel from "../components/StrategyPanel/StrategyPanel";
import PnlChart from "../components/PnlChart/PnlChart";
import RiskGauge from "../components/RiskGauge/RiskGauge";
import SignalFeed from "../components/SignalFeed/SignalFeed";
import AlertFeed from "../components/AlertFeed/AlertFeed";
import TradeBlotter from "../components/TradeBlotter/TradeBlotter";
import TabScreenWithStickyHeader, {
  tabScreenLargeHeaderStyle,
} from "../components/TabScreenWithStickyHeader/TabScreenWithStickyHeader";

export default function DashboardScreen() {
  useCoinbaseTicker();
  const { width } = useWindowDimensions();
  const isWide = width >= 768;

  const {
    datasetTrades,
    fullHistoryTrades,
    loading: fullHistoryLoading,
  } = useFullHistoryTrades();
  const connected = useSelector(selectBotConnected);
  const status = useSelector(selectBotStatus);
  const cfg = useSelector(selectBotConfig);
  const risk = useSelector(selectBotRisk);
  const recentTradesListenerHydrated = useSelector(
    selectRecentTradesListenerHydrated,
  );
  const isPaper =
    typeof status?.paperTradeOverride === "boolean"
      ? status.paperTradeOverride
      : (cfg?.paperTrade ?? true);
  const allTimePnlSeries = useMemo(
    () => buildAllTimePnlSeries(datasetTrades, isPaper),
    [datasetTrades, isPaper],
  );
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
    <TabScreenWithStickyHeader stickyTitle="DASHBOARD">
      <Text style={tabScreenLargeHeaderStyle}>DASHBOARD</Text>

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
          style={[isWide ? styles.flex1 : undefined, !isWide && styles.gapTop]}
        >
          <AlertFeed />
        </View>
      </View>
    </TabScreenWithStickyHeader>
  );
}

const styles = StyleSheet.create({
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
});

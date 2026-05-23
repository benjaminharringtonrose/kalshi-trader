import React from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotStatus,
  selectHomeFirestoreReady,
} from "../store/selectors";
import { useCoinbaseTicker } from "../hooks/useCoinbaseTicker";
import { useFullHistoryTrades } from "../hooks/useFullHistoryTrades";
import { useAllTimePnlSeries } from "../hooks/useAllTimePnlSeries";
import { isPaperTradingEffective } from "../utils/paperTrading";
import StatusBar from "../components/StatusBar/StatusBar";
import LivePrices from "../components/LivePrices/LivePrices";
import StatsPanel from "../components/StatsPanel/StatsPanel";
import PnlChart from "../components/PnlChart/PnlChart";
import RiskGauge from "../components/RiskGauge/RiskGauge";
import SignalFeed from "../components/SignalFeed/SignalFeed";
import AlertFeed from "../components/AlertFeed/AlertFeed";
import TradeBlotter from "../components/TradeBlotter/TradeBlotter";
import ShowExternalTradesToggle from "../components/ShowExternalTradesToggle/ShowExternalTradesToggle";
import { useAnalyticsFilteredTrades } from "../hooks/useAnalyticsFilteredTrades";
import TabScreenWithStickyHeader, {
  tabScreenLargeHeaderStyle,
} from "../components/TabScreenWithStickyHeader/TabScreenWithStickyHeader";
import {
  DASHBOARD_COLUMN_SPACER,
  DASHBOARD_SECTION_GAP,
  DASHBOARD_WIDE_MIN_WIDTH,
} from "../constants/dashboardChrome";

export default function DashboardScreen() {
  useCoinbaseTicker();
  const { width } = useWindowDimensions();

  const isWide = width >= DASHBOARD_WIDE_MIN_WIDTH;

  const status = useSelector(selectBotStatus);
  const cfg = useSelector(selectBotConfig);
  const homeFirestoreReady = useSelector(selectHomeFirestoreReady);

  const {
    datasetTrades,
    fullHistoryTrades,
    loading: fullHistoryLoading,
  } = useFullHistoryTrades();

  const isPaper = isPaperTradingEffective(status, cfg);

  const analyticsTrades = useAnalyticsFilteredTrades(datasetTrades);

  const allTimePnlSeries = useAllTimePnlSeries(analyticsTrades, isPaper);

  const chartAndHistoryReady =
    !fullHistoryLoading &&
    (allTimePnlSeries.length >= 2 || fullHistoryTrades !== null);

  const showStatusBarActions = homeFirestoreReady && chartAndHistoryReady;

  return (
    <TabScreenWithStickyHeader stickyTitle="DASHBOARD">
      <Text style={tabScreenLargeHeaderStyle}>DASHBOARD</Text>
      <StatusBar showActionButtons={showStatusBarActions} />
      <View style={styles.gap} />
      <ShowExternalTradesToggle />
      <View style={styles.gap} />
      <StatsPanel />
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
      <LivePrices />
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
    height: DASHBOARD_SECTION_GAP,
  },
  gapTop: {
    marginTop: DASHBOARD_SECTION_GAP,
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
    width: DASHBOARD_COLUMN_SPACER,
  },
  flex1: {
    flex: 1,
  },
});

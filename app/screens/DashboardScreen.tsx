import React, { useMemo, useRef } from "react";
import {
  Animated,
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { useCoinbaseTicker } from "../hooks/useCoinbaseTicker";
import { useFullHistoryTrades } from "../hooks/useFullHistoryTrades";
import { buildAllTimePnlSeries } from "../components/utils/pnlChart";
import StatusBar from "../components/StatusBar";
import CryptoPrices from "../components/CryptoPrices";
import StrategyPanel from "../components/StrategyPanel";
import PnlChart from "../components/PnlChart";
import RiskGauge from "../components/RiskGauge";
import SignalFeed from "../components/SignalFeed";
import AlertFeed from "../components/AlertFeed";
import TradeBlotter from "../components/TradeBlotter";

const STICKY_HEADER_SCROLL_RANGE = 56;
/** Vertical padding above and below the condensed title (matches outer `paddingBottom`). */
const STICKY_HEADER_EDGE_PADDING = 10;

export default function DashboardScreen() {
  useCoinbaseTicker();
  const { width } = useWindowDimensions();
  const isWide = width >= 768;
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const scrollY = useRef(new Animated.Value(0)).current;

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

  const stickyOpacity = scrollY.interpolate({
    inputRange: [0, STICKY_HEADER_SCROLL_RANGE * 0.35, STICKY_HEADER_SCROLL_RANGE],
    outputRange: [0, 0.35, 1],
    extrapolate: "clamp",
  });

  const stickyTranslateY = scrollY.interpolate({
    inputRange: [0, STICKY_HEADER_SCROLL_RANGE],
    outputRange: [-14, 0],
    extrapolate: "clamp",
  });

  const contentTopPad = insets.top + 8;

  return (
    <View style={styles.root}>
      <Animated.ScrollView
        style={styles.scroll}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: false },
        )}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: contentTopPad,
            paddingBottom: tabBarHeight + 28,
          },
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
      </Animated.ScrollView>

      <Animated.View
        pointerEvents="none"
        style={[
          styles.stickyHeaderOuter,
          {
            paddingTop: insets.top + STICKY_HEADER_EDGE_PADDING,
            opacity: stickyOpacity,
            transform: [{ translateY: stickyTranslateY }],
          },
        ]}
      >
        <View
          style={[
            styles.stickyHeaderInner,
            Platform.OS === "web" && styles.stickyHeaderInnerWeb,
          ]}
        >
          <Text style={styles.stickyTitle}>KALSHI TRADER</Text>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#030712",
  },
  scroll: {
    flex: 1,
    backgroundColor: "#030712",
  },
  content: {
    paddingHorizontal: 16,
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
  stickyHeaderOuter: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    paddingBottom: STICKY_HEADER_EDGE_PADDING,
    backgroundColor: "rgba(3, 7, 18, 0.92)",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(148, 163, 184, 0.25)",
  },
  /** Matches `content` horizontal rails; web uses same max width as the scroll body. */
  stickyHeaderInner: {
    width: "100%",
    paddingHorizontal: 16,
  },
  stickyHeaderInnerWeb: {
    maxWidth: 1200,
    alignSelf: "center",
  },
  stickyTitle: {
    color: "#e5e7eb",
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.5,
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

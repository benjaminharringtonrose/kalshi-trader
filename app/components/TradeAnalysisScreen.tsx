import React, { useMemo } from "react";
import { ScrollView, View, StyleSheet } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import {
  buildCliPrintModel,
  type TradeRecord as CliTradeRecord,
} from "@kalshi/cli-trade-analysis";
import { firebaseConfig } from "../lib/firebase";
import { renderCliPrint } from "./utils/tradeAnalysisCli";

export default function TradeAnalysisScreen() {
  const recentTrades = useSelector((s: RootState) => s.trades.recentTrades);
  const fullHistoryTrades = useSelector(
    (s: RootState) => s.trades.fullHistoryTrades,
  );
  const trades = fullHistoryTrades ?? recentTrades;
  const tabBarHeight = useBottomTabBarHeight();

  const model = useMemo(
    () =>
      buildCliPrintModel(trades as CliTradeRecord[], {
        projectId: firebaseConfig.projectId,
        outputPath: "(live)",
      }),
    [trades],
  );

  const lines = useMemo(() => renderCliPrint(model), [model]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: tabBarHeight + 32 },
      ]}
      nestedScrollEnabled
    >
      <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator>
        <View style={styles.wide}>{lines}</View>
      </ScrollView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    paddingVertical: 16,
    maxWidth: 1200,
    alignSelf: "center",
    width: "100%",
  },
  wide: { paddingHorizontal: 16, minWidth: 720 },
});

import React, { useMemo } from "react";
import { ScrollView, Text, View, StyleSheet } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import {
  buildCliPrintModel,
  type TradeRecord as CliTradeRecord,
} from "@kalshi/cli-trade-analysis";
import { firebaseConfig } from "../lib/firebase";
import { useFullHistoryTrades } from "../hooks/useFullHistoryTrades";
import AnalyticsModelView from "./analytics/AnalyticsModelView";
import RecentLossesDiagnosticsSection from "./analytics/RecentLossesDiagnosticsSection";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";

export default function TradeAnalysisScreen() {
  const {
    datasetTrades,
    isPartialDataset,
    fullHistoryStale,
    loadFullHistory,
    loading: fullHistoryLoading,
    error: fullHistoryError,
  } = useFullHistoryTrades();

  const model = useMemo(
    () =>
      buildCliPrintModel(datasetTrades as CliTradeRecord[], {
        projectId: firebaseConfig.projectId,
        outputPath: "(app)",
      }),
    [datasetTrades],
  );
  const aiModelStatus = useSelector((s: RootState) => s.bot.aiModel);
  const aiModelConfidenceThreshold = useSelector(
    (s: RootState) => s.bot.config?.aiModelConfidenceThreshold,
  );
  const aiModelConfidenceLowerBound = useSelector(
    (s: RootState) => s.bot.config?.aiModelConfidenceLowerBound,
  );
  const aiModelConfidenceUpperBound = useSelector(
    (s: RootState) => s.bot.config?.aiModelConfidenceUpperBound,
  );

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
      <Text style={styles.header}>ANALYTICS</Text>

      <AnalyticsModelView
        model={model}
        trades={datasetTrades}
        aiModelStatus={aiModelStatus}
        aiModelConfidenceThreshold={aiModelConfidenceThreshold}
        aiModelConfidenceLowerBound={aiModelConfidenceLowerBound}
        aiModelConfidenceUpperBound={aiModelConfidenceUpperBound}
        onRefreshDataset={loadFullHistory}
        refreshDatasetLoading={fullHistoryLoading}
        isPartialDataset={isPartialDataset}
        fullHistoryStale={fullHistoryStale}
        datasetRefreshError={fullHistoryError}
      />

      <View style={styles.lossesSection}>
        <RecentLossesDiagnosticsSection
          trades={datasetTrades}
          isPartialDataset={isPartialDataset}
        />
      </View>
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
  lossesSection: {
    marginTop: 8,
  },
});

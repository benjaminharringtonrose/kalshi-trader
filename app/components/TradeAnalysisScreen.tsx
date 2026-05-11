import React, { useMemo } from "react";
import { Text, View, StyleSheet } from "react-native";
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
import TabScreenWithStickyHeader, {
  tabScreenLargeHeaderStyle,
} from "./TabScreenWithStickyHeader";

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

  return (
    <TabScreenWithStickyHeader
      stickyTitle="ANALYTICS"
      contentContainerStyle={{ flexGrow: 1 }}
    >
      <Text style={tabScreenLargeHeaderStyle}>ANALYTICS</Text>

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
    </TabScreenWithStickyHeader>
  );
}

const styles = StyleSheet.create({
  lossesSection: {
    marginTop: 8,
  },
});

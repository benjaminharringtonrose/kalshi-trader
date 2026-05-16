import React, { useMemo } from "react";
import { Text, View, StyleSheet } from "react-native";
import {
  buildCliPrintModel,
  type TradeRecord as CliTradeRecord,
} from "@kalshi/cli-trade-analysis";
import { firebaseConfig } from "../utils/firebase";
import { useFullHistoryTrades } from "../hooks/useFullHistoryTrades";
import AnalyticsModelView from "./AnalyticsModelView/AnalyticsModelView";
import RecentLossesDiagnosticsSection from "./RecentLossesDiagnosticsSection/RecentLossesDiagnosticsSection";
import { useSelector } from "react-redux";
import {
  selectAiModelConfidenceGate,
  selectBotAiModel,
} from "../store/selectors";
import TabScreenWithStickyHeader, {
  tabScreenLargeHeaderStyle,
} from "./TabScreenWithStickyHeader/TabScreenWithStickyHeader";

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
  const aiModelStatus = useSelector(selectBotAiModel);
  const {
    threshold: aiModelConfidenceThreshold,
    lower: aiModelConfidenceLowerBound,
    upper: aiModelConfidenceUpperBound,
  } = useSelector(selectAiModelConfidenceGate);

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

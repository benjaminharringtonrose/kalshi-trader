import React, { useMemo } from "react";
import { View, Text, StyleSheet } from "react-native";
import RecentLossesDiagnosticsSection from "@/components/RecentLossesDiagnosticsSection/RecentLossesDiagnosticsSection";
import TabScreenWithStickyHeader, {
  tabScreenLargeHeaderStyle,
} from "@/components/TabScreenWithStickyHeader/TabScreenWithStickyHeader";
import { useFullHistoryTrades } from "@/hooks/useFullHistoryTrades";
import {
  buildCliPrintModel,
  type TradeRecord as CliTradeRecord,
} from "@kalshi/cli-trade-analysis";
import { firebaseConfig } from "@/utils/firebase";
import { useSelector } from "react-redux";
import {
  selectAiModelConfidenceGate,
  selectBotAiModel,
} from "@/store/selectors";
import AnalyticsModelView from "@/components/AnalyticsModelView/AnalyticsModelView";

export default function AnalysisTabScreen() {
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

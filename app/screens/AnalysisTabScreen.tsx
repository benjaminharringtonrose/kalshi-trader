import React from "react";
import { View, Text, StyleSheet } from "react-native";
import ShowExternalTradesToggle from "@/components/ShowExternalTradesToggle/ShowExternalTradesToggle";
import RecentLossesDiagnosticsSection from "@/components/RecentLossesDiagnosticsSection/RecentLossesDiagnosticsSection";
import TabScreenWithStickyHeader, {
  tabScreenLargeHeaderStyle,
} from "@/components/TabScreenWithStickyHeader/TabScreenWithStickyHeader";
import { useAnalyticsFilteredTrades } from "@/hooks/useAnalyticsFilteredTrades";
import { useCliPrintModel } from "@/hooks/useCliPrintModel";
import { useFullHistoryTrades } from "@/hooks/useFullHistoryTrades";
import { useSelector } from "react-redux";
import {
  selectAiModelConfidenceGate,
  selectBotAiModel,
} from "@/store/selectors";
import AnalyticsModelView from "@/components/AnalyticsModelView/AnalyticsModelView";

export default function AnalysisTabScreen() {
  const aiModelStatus = useSelector(selectBotAiModel);

  const {
    threshold: aiModelConfidenceThreshold,
    lower: aiModelConfidenceLowerBound,
    upper: aiModelConfidenceUpperBound,
  } = useSelector(selectAiModelConfidenceGate);

  const {
    datasetTrades,
    isPartialDataset,
    fullHistoryStale,
    loadFullHistory,
    loading: fullHistoryLoading,
    error: fullHistoryError,
  } = useFullHistoryTrades();

  const analyticsTrades = useAnalyticsFilteredTrades(datasetTrades);
  const model = useCliPrintModel(analyticsTrades);

  return (
    <TabScreenWithStickyHeader
      stickyTitle="ANALYTICS"
      contentContainerStyle={styles.container}
    >
      <Text style={tabScreenLargeHeaderStyle}>ANALYTICS</Text>
      <ShowExternalTradesToggle />
      <View style={styles.toggleGap} />
      <AnalyticsModelView
        model={model}
        trades={analyticsTrades}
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
          trades={analyticsTrades}
          isPartialDataset={isPartialDataset}
        />
      </View>
    </TabScreenWithStickyHeader>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
  },
  toggleGap: {
    height: 12,
  },
  lossesSection: {
    marginTop: 8,
  },
});

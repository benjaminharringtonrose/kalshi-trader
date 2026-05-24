import React, { useCallback } from "react";
import { View, StyleSheet } from "react-native";
import { useToast } from "@/context/ToastContext";
import ShowExternalTradesToggle from "@/components/ShowExternalTradesToggle/ShowExternalTradesToggle";
import RecentLossesDiagnosticsSection from "@/components/RecentLossesDiagnosticsSection/RecentLossesDiagnosticsSection";
import TabScreenScroll from "@/components/TabScreenScroll/TabScreenScroll";
import { useAnalyticsFilteredTrades } from "@/hooks/useAnalyticsFilteredTrades";
import { useCliPrintModel } from "@/hooks/useCliPrintModel";
import { useFullHistoryTrades } from "@/hooks/useFullHistoryTrades";
import { useSelector } from "react-redux";
import {
  selectAiModelConfidenceGate,
  selectBotAiModel,
} from "@/store/selectors";
import { SettledSection } from "@/components/AnalyticsModelView/SettledSection";
import { AiModelSection } from "@/components/AnalyticsModelView/AiModelSection";
import AiLossAnalysisSection from "@/components/AiLossAnalysisSection/AiLossAnalysisSection";
import { AiDrivenTradesSection } from "@/components/AnalyticsModelView/AiDrivenTradesSection";
import { BestWorstHighlightsSection } from "@/components/AnalyticsModelView/BestWorstHighlightsSection";
import { RankableBucketTable } from "@/components/AnalyticsModelView/RankableBucketTable";
import {
  filterRenderableTimeToCloseBuckets,
  filterUnknownBucketRows,
} from "@/components/AnalyticsModelView/utils";
import { HourOfDayBucketTable } from "@/components/AnalyticsModelView/HourOfDayBucketTable";
import { DayOfWeekBucketTable } from "@/components/AnalyticsModelView/DayOfWeekBucketTable";
import { EntryDateBucketTable } from "@/components/AnalyticsModelView/EntryDateBucketTable";
import { AssetPrefixSection } from "@/components/AnalyticsModelView/AssetPrefixSection";

export default function AnalysisTabScreen() {
  const { showToast } = useToast();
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

  const handleRefreshDataset = useCallback(async () => {
    const ok = await loadFullHistory();
    if (ok) {
      showToast({
        message: isPartialDataset
          ? "Full history loaded"
          : "Analytics history refreshed",
        type: "success",
      });
    } else {
      showToast({ message: "Analytics refresh failed", type: "error" });
    }
  }, [isPartialDataset, loadFullHistory, showToast]);

  return (
    <TabScreenScroll title="ANALYTICS" contentContainerStyle={styles.container}>
      <ShowExternalTradesToggle />
      <View style={styles.toggleGap} />
      <SettledSection
        s={model.settled ?? null}
        onRefreshDataset={handleRefreshDataset}
        refreshDatasetLoading={fullHistoryLoading}
        isPartialDataset={isPartialDataset}
        fullHistoryStale={fullHistoryStale}
        datasetRefreshError={fullHistoryError}
      />
      <AiModelSection
        trades={analyticsTrades}
        aiModelStatus={aiModelStatus}
        aiModelConfidenceThreshold={aiModelConfidenceThreshold}
        aiModelConfidenceLowerBound={aiModelConfidenceLowerBound}
        aiModelConfidenceUpperBound={aiModelConfidenceUpperBound}
        onRefreshTrades={loadFullHistory}
      />
      <AiLossAnalysisSection
        trades={analyticsTrades}
        aiModelConfidenceThreshold={aiModelConfidenceThreshold}
        aiModelConfidenceLowerBound={aiModelConfidenceLowerBound}
        aiModelConfidenceUpperBound={aiModelConfidenceUpperBound}
        isPartialDataset={isPartialDataset}
      />
      <AiDrivenTradesSection trades={analyticsTrades} />
      {model.settled ? (
        <BestWorstHighlightsSection
          best5={model.settled.best5}
          worst5={model.settled.worst5}
        />
      ) : null}
      <RankableBucketTable
        title="By reported edge %"
        rows={model.buckets.byReportedEdgePct}
        showAvgEdge
      />
      <RankableBucketTable
        title="By effective entry price"
        rows={model.buckets.byEffectiveEntryPrice}
      />
      <RankableBucketTable
        title="By time to close at entry"
        rows={filterRenderableTimeToCloseBuckets(
          model.buckets.byTimeToCloseAtEntry,
        )}
      />
      <RankableBucketTable
        title="By entry hour bucket"
        rows={filterUnknownBucketRows(model.buckets.byEntryHourEt)}
      />
      <HourOfDayBucketTable rows={model.buckets.byEntryHourOfDayEt} />
      <DayOfWeekBucketTable rows={model.buckets.byEntryDayOfWeekEt} />
      <EntryDateBucketTable rows={model.buckets.byEntryDateEt} />
      <AssetPrefixSection model={model} />
      <RecentLossesDiagnosticsSection
        trades={analyticsTrades}
        isPartialDataset={isPartialDataset}
      />
    </TabScreenScroll>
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

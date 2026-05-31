import React, { useCallback, useMemo, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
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
import { AnalyticsWindowToggle } from "@/components/AnalyticsModelView/AnalyticsWindowToggle";
import {
  analyticsWindowMetaFromTrades,
  filterTradesByAnalyticsWindow,
  type AnalyticsWindow,
} from "@/components/AnalyticsModelView/analyticsWindow";
import { fmtAnalysisTimestampEt } from "@/components/AnalyticsModelView/formatting";
import { styles as analyticsStyles } from "@/components/AnalyticsModelView/styles";

export default function AnalysisTabScreen() {
  const { showToast } = useToast();
  const aiModelStatus = useSelector(selectBotAiModel);
  const [analyticsWindow, setAnalyticsWindow] =
    useState<AnalyticsWindow>("allTime");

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
  const windowTrades = useMemo(
    () => filterTradesByAnalyticsWindow(analyticsTrades, analyticsWindow),
    [analyticsTrades, analyticsWindow],
  );
  const windowMeta = useMemo(
    () => analyticsWindowMetaFromTrades(windowTrades, analyticsWindow),
    [windowTrades, analyticsWindow],
  );
  const model = useCliPrintModel(windowTrades);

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
      <AnalyticsWindowToggle
        window={analyticsWindow}
        onWindowChange={setAnalyticsWindow}
      />
      {windowMeta ? (
        <Text style={analyticsStyles.meta}>
          Entry createdAt ≥{" "}
          {fmtAnalysisTimestampEt(windowMeta.entryCreatedAtGte)} · as of{" "}
          {fmtAnalysisTimestampEt(windowMeta.asOf)} ·{" "}
          {windowMeta.settledTradesInWindow} settled in window
        </Text>
      ) : null}
      <SettledSection
        s={model.settled ?? null}
        onRefreshDataset={handleRefreshDataset}
        refreshDatasetLoading={fullHistoryLoading}
        isPartialDataset={isPartialDataset}
        fullHistoryStale={fullHistoryStale}
        datasetRefreshError={fullHistoryError}
      />
      <AiModelSection
        trades={windowTrades}
        aiModelStatus={aiModelStatus}
        aiModelConfidenceThreshold={aiModelConfidenceThreshold}
        aiModelConfidenceLowerBound={aiModelConfidenceLowerBound}
        aiModelConfidenceUpperBound={aiModelConfidenceUpperBound}
        onRefreshTrades={loadFullHistory}
      />
      <AiLossAnalysisSection
        trades={windowTrades}
        aiModelConfidenceThreshold={aiModelConfidenceThreshold}
        aiModelConfidenceLowerBound={aiModelConfidenceLowerBound}
        aiModelConfidenceUpperBound={aiModelConfidenceUpperBound}
        isPartialDataset={isPartialDataset}
      />
      <AiDrivenTradesSection trades={windowTrades} />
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
        trades={windowTrades}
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

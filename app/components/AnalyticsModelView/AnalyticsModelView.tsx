import React, { memo, type FC } from "react";
import { View } from "react-native";
import type { CliPrintModel } from "@kalshi/cli-trade-analysis";
import type { AiModelStatus, TradeRecord } from "../../utils/types";
import AiLossAnalysisSection from "../AiLossAnalysisSection/AiLossAnalysisSection";
import { AiModelSection } from "./AiModelSection";
import { AiDrivenTradesSection } from "./AiDrivenTradesSection";
import { AssetPrefixSection } from "./AssetPrefixSection";
import { BestWorstHighlightsSection } from "./BestWorstHighlightsSection";
import { DayOfWeekBucketTable } from "./DayOfWeekBucketTable";
import { EntryDateBucketTable } from "./EntryDateBucketTable";
import { HourOfDayBucketTable } from "./HourOfDayBucketTable";
import { RankableBucketTable } from "./RankableBucketTable";
import { SettledSection } from "./SettledSection";
import { filterRenderableTimeToCloseBuckets, filterUnknownBucketRows } from "./utils";

interface AnalyticsModelViewProps {
  model: CliPrintModel;
  trades: TradeRecord[];
  aiModelStatus: AiModelStatus | null;
  aiModelConfidenceThreshold?: number;
  aiModelConfidenceLowerBound?: number;
  aiModelConfidenceUpperBound?: number;
  onRefreshDataset?: () => void;
  refreshDatasetLoading?: boolean;
  isPartialDataset?: boolean;
  fullHistoryStale?: boolean;
  datasetRefreshError?: string | null;
}

const AnalyticsModelView: FC<AnalyticsModelViewProps> = ({
  model,
  trades,
  aiModelStatus,
  aiModelConfidenceThreshold,
  aiModelConfidenceLowerBound,
  aiModelConfidenceUpperBound,
  onRefreshDataset,
  refreshDatasetLoading,
  isPartialDataset,
  fullHistoryStale,
  datasetRefreshError,
}) => {
  const s = model.settled;

  return (
    <View>
      <SettledSection
        s={s ?? null}
        onRefreshDataset={onRefreshDataset}
        refreshDatasetLoading={refreshDatasetLoading}
        isPartialDataset={isPartialDataset}
        fullHistoryStale={fullHistoryStale}
        datasetRefreshError={datasetRefreshError}
      />
      <AiModelSection
        trades={trades}
        aiModelStatus={aiModelStatus}
        aiModelConfidenceThreshold={aiModelConfidenceThreshold}
        aiModelConfidenceLowerBound={aiModelConfidenceLowerBound}
        aiModelConfidenceUpperBound={aiModelConfidenceUpperBound}
        onRefreshTrades={onRefreshDataset}
      />
      <AiLossAnalysisSection
        trades={trades}
        aiModelConfidenceThreshold={aiModelConfidenceThreshold}
        aiModelConfidenceLowerBound={aiModelConfidenceLowerBound}
        aiModelConfidenceUpperBound={aiModelConfidenceUpperBound}
        isPartialDataset={isPartialDataset}
      />
      <AiDrivenTradesSection trades={trades} />
      {s ? (
        <BestWorstHighlightsSection best5={s.best5} worst5={s.worst5} />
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
    </View>
  );
};

export default memo(AnalyticsModelView);

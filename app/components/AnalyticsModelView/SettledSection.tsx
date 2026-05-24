import React, { memo } from "react";
import { View, Text } from "react-native";
import ActionButton from "../ActionButton/ActionButton";
import type { SettledSummary } from "./types";
import { fmtCurrency, fmtMoney, fmtPct } from "./formatting";
import { MetricRow, MetricPnlRow } from "./MetricRows";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";

interface SettledSectionProps {
  s: SettledSummary | null;
  onRefreshDataset?: () => void;
  refreshDatasetLoading?: boolean;
  isPartialDataset?: boolean;
  fullHistoryStale?: boolean;
  datasetRefreshError?: string | null;
}

export const SettledSection = memo(function SettledSection({
  s,
  onRefreshDataset,
  refreshDatasetLoading,
  isPartialDataset,
  fullHistoryStale,
  datasetRefreshError,
}: SettledSectionProps) {
  return (
    <View style={styles.settledCard}>
      <View style={styles.settledHeaderRow}>
        <Text style={styles.settledSectionTitle}>SETTLED</Text>
        {onRefreshDataset ? (
          <ActionButton
            iconName="refresh"
            accessibilityLabel={
              isPartialDataset ? "Load full history" : "Refresh full history"
            }
            onPress={onRefreshDataset}
            loading={refreshDatasetLoading ?? false}
          />
        ) : null}
      </View>
      {isPartialDataset || fullHistoryStale ? (
        <Text style={styles.meta}>
          {isPartialDataset
            ? "Stats use last 200 trades until you load full history."
            : "Full history may be stale — refresh to update."}
        </Text>
      ) : null}
      {datasetRefreshError ? (
        <Text style={styles.settledError}>{datasetRefreshError}</Text>
      ) : null}
      {s ? (
        <>
          <View style={styles.settledHero}>
            <Text style={styles.settledHeroLabel}>Total P&amp;L</Text>
            <Text style={[styles.settledHeroAmount, pnlColorStyle(s.totalPnl)]}>
              {fmtMoney(s.totalPnl)}
            </Text>
          </View>
          <View style={styles.settledKpiRow}>
            <View style={styles.settledKpi}>
              <Text style={styles.settledKpiLabel}>Win rate</Text>
              <Text style={styles.settledKpiValue}>{fmtPct(s.winRate)}</Text>
            </View>
            <View style={styles.settledKpi}>
              <Text style={styles.settledKpiLabel}>Settled</Text>
              <Text style={styles.settledKpiValue}>{s.count}</Text>
            </View>
            <View style={styles.settledKpi}>
              <Text style={styles.settledKpiLabel}>W / L / flat</Text>
              <Text style={styles.settledKpiValue} numberOfLines={1}>
                {s.wins} · {s.losses} · {s.flat}
              </Text>
            </View>
          </View>
          <View style={styles.settledDivider} />
          <Text style={styles.settledGroupLabel}>Averages</Text>
          <MetricPnlRow label="Avg P&amp;L" amount={s.avgPnl} compact />
          <MetricPnlRow label="Avg win" amount={s.avgWin} compact />
          <MetricPnlRow label="Avg loss" amount={s.avgLoss} compact />
          <View style={styles.settledDivider} />
          <Text style={styles.settledGroupLabel}>Costs &amp; edge</Text>
          <MetricRow
            label="Total fees"
            value={fmtCurrency(s.totalFees)}
            compact
          />
          <MetricRow
            label="Total cost"
            value={fmtCurrency(s.totalCost)}
            compact
          />
          <MetricPnlRow
            label="P&L if all won"
            amount={s.totalMaxWinPnl}
            compact
          />
          <MetricRow
            label="Fee / cost"
            value={fmtPct(s.feeToCostRatio)}
            compact
          />
          <MetricRow
            label="Avg edge %"
            value={`${s.avgEdgePct.toFixed(1)}%`}
            compact
          />
          {s.avgEdgeWinners != null || s.avgEdgeLosers != null ? (
            <>
              <View style={styles.settledDivider} />
              <Text style={styles.settledGroupLabel}>Edge by outcome</Text>
              {s.avgEdgeWinners != null ? (
                <MetricRow
                  label="Avg edge (winners)"
                  value={`${s.avgEdgeWinners.toFixed(1)}%`}
                  compact
                />
              ) : null}
              {s.avgEdgeLosers != null ? (
                <MetricRow
                  label="Avg edge (losers)"
                  value={`${s.avgEdgeLosers.toFixed(1)}%`}
                  compact
                />
              ) : null}
            </>
          ) : null}
        </>
      ) : (
        <Text style={styles.muted}>No settled trades in dataset.</Text>
      )}
    </View>
  );
});

import React, { memo, useMemo, useState } from "react";
import { View, Text } from "react-native";
import type { BucketRow } from "@kalshi/cli-trade-analysis";
import HapticPressable from "../HapticPressable/HapticPressable";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import type { ReportOrderSort } from "./types";
import { bucketSortOptions, sortedBucketRows } from "./utils";
import { fmtMoney, fmtPct } from "./formatting";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";

interface RankableBucketTableProps {
  title: string;
  rows: BucketRow[];
  showAvgEdge?: boolean;
  orderChipLabel?: string;
}

export const RankableBucketTable = memo(function RankableBucketTable({
  title,
  rows,
  showAvgEdge,
  orderChipLabel = "Bucket",
}: RankableBucketTableProps) {
  const [sort, setSort] = useState<ReportOrderSort>("report");
  const options = useMemo(
    () => bucketSortOptions(orderChipLabel),
    [orderChipLabel],
  );
  const sorted = useMemo(() => sortedBucketRows(rows, sort), [rows, sort]);

  if (!rows.length) return null;

  return (
    <CollapsibleSection title={title}>
      <View style={styles.rankByRow}>
        <Text style={styles.rankByLabel}>Rank by</Text>
        <View style={styles.rankChips}>
          {options.map(({ key, label }) => (
            <HapticPressable
              key={key}
              onPress={() => setSort(key)}
              style={[styles.rankChip, sort === key && styles.rankChipActive]}
            >
              <Text
                style={[
                  styles.rankChipText,
                  sort === key && styles.rankChipTextActive,
                ]}
              >
                {label}
              </Text>
            </HapticPressable>
          ))}
        </View>
      </View>
      <View style={styles.tableHeader}>
        <Text style={[styles.th, styles.thBucket]}>Bucket</Text>
        <Text style={styles.th}>N</Text>
        <Text style={styles.th}>Win%</Text>
        <Text style={styles.th}>P&amp;L</Text>
        {showAvgEdge ? <Text style={styles.th}>Avg edge</Text> : null}
      </View>
      {sorted.map((r) => (
        <View key={r.bucket} style={styles.tableRow}>
          <Text style={[styles.td, styles.tdBucket]} numberOfLines={1}>
            {r.bucket}
          </Text>
          <Text style={styles.td}>{r.count}</Text>
          <Text style={styles.td}>{fmtPct(r.winRate)}</Text>
          <Text
            style={[styles.td, styles.tableCellPnl, pnlColorStyle(r.totalPnl)]}
          >
            {fmtMoney(r.totalPnl)}
          </Text>
          {showAvgEdge ? (
            <Text style={styles.td}>{r.avgEdgePct.toFixed(1)}%</Text>
          ) : null}
        </View>
      ))}
    </CollapsibleSection>
  );
});

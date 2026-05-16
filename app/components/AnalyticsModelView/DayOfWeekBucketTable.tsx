import React, { memo, useMemo, useState } from "react";
import { View, Text } from "react-native";
import type { BucketRow } from "@kalshi/cli-trade-analysis";
import HapticPressable from "../HapticPressable/HapticPressable";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import { DAY_OF_WEEK_SORT_OPTIONS } from "./constants";
import type { DayOfWeekSort } from "./types";
import { filterUnknownBucketRows, sortedDayOfWeekRows } from "./utils";
import { fmtMoney, fmtPct } from "./formatting";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";

export const DayOfWeekBucketTable = memo(function DayOfWeekBucketTable({
  rows,
}: {
  rows: BucketRow[];
}) {
  const [sort, setSort] = useState<DayOfWeekSort>("day");
  const withoutUnknown = useMemo(() => filterUnknownBucketRows(rows), [rows]);
  const sorted = useMemo(
    () => sortedDayOfWeekRows(withoutUnknown, sort),
    [withoutUnknown, sort],
  );

  if (!withoutUnknown.length) return null;

  return (
    <CollapsibleSection title="By entry day of week">
      <View style={styles.rankByRow}>
        <Text style={styles.rankByLabel}>Rank by</Text>
        <View style={styles.rankChips}>
          {DAY_OF_WEEK_SORT_OPTIONS.map(({ key, label }) => (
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
        </View>
      ))}
    </CollapsibleSection>
  );
});

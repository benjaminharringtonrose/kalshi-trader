import React, { memo, useMemo, useState } from "react";
import { View, Text } from "react-native";
import type { BucketRow } from "@kalshi/cli-trade-analysis";
import HapticPressable from "../HapticPressable/HapticPressable";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import { ENTRY_DATE_SORT_OPTIONS } from "./constants";
import type { EntryDateSort } from "./types";
import { sortedEntryDateRows } from "./utils";
import { formatEntryDateEtDisplay, fmtMoney, fmtPct } from "./formatting";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";

export const EntryDateBucketTable = memo(function EntryDateBucketTable({
  rows,
}: {
  rows: BucketRow[];
}) {
  const [sort, setSort] = useState<EntryDateSort>("date");
  const sorted = useMemo(() => sortedEntryDateRows(rows, sort), [rows, sort]);

  if (!rows.length) return null;

  return (
    <CollapsibleSection title="By entry date">
      <View style={styles.rankByRow}>
        <Text style={styles.rankByLabel}>Rank by</Text>
        <View style={styles.rankChips}>
          {ENTRY_DATE_SORT_OPTIONS.map(({ key, label }) => (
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
          <Text style={[styles.td, styles.tdBucket]} numberOfLines={2}>
            {formatEntryDateEtDisplay(r.bucket)}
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

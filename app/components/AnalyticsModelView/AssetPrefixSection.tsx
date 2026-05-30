import React, { memo, useMemo, useState } from "react";
import { View, Text } from "react-native";
import type { CliPrintModel } from "@kalshi/cli-trade-analysis";
import HapticPressable from "../HapticPressable/HapticPressable";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import { ASSET_PREFIX_SORT_OPTIONS } from "./constants";
import type { EntryDateSort } from "./types";
import { assetPrefixStatsToBucketRows, sortedEntryDateRows } from "./utils";
import { fmtMoney, fmtPct } from "./formatting";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";

export const AssetPrefixSection = memo(function AssetPrefixSection({
  model,
}: {
  model: CliPrintModel;
}) {
  const [sort, setSort] = useState<EntryDateSort>("pnl");
  const bucketRows = useMemo(
    () => assetPrefixStatsToBucketRows(model.byAssetPrefix),
    [model.byAssetPrefix],
  );
  const sorted = useMemo(
    () => sortedEntryDateRows(bucketRows, sort),
    [bucketRows, sort],
  );

  return (
    <CollapsibleSection title="By asset prefix">
      {!model.byAssetPrefix.length ? (
        <Text style={styles.muted}>No settled trades in this window.</Text>
      ) : (
        <>
          <View style={styles.rankByRow}>
            <Text style={styles.rankByLabel}>Rank by</Text>
            <View style={styles.rankChips}>
              {ASSET_PREFIX_SORT_OPTIONS.map(({ key, label }) => (
                <HapticPressable
                  key={key}
                  onPress={() => setSort(key)}
                  style={[
                    styles.rankChip,
                    sort === key && styles.rankChipActive,
                  ]}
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
            <Text style={[styles.th, styles.thBucket]}>Probability</Text>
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
                style={[
                  styles.td,
                  styles.tableCellPnl,
                  pnlColorStyle(r.totalPnl),
                ]}
              >
                {fmtMoney(r.totalPnl)}
              </Text>
            </View>
          ))}
        </>
      )}
    </CollapsibleSection>
  );
});

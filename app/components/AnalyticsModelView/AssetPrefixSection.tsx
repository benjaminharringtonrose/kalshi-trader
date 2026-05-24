import React, { memo, useMemo, useState } from "react";
import { View, Text } from "react-native";
import type { CliPrintModel } from "@kalshi/cli-trade-analysis";
import HapticPressable from "../HapticPressable/HapticPressable";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import {
  ASSET_PREFIX_SORT_OPTIONS,
} from "./constants";
import type { AssetPrefixWindow, EntryDateSort } from "./types";
import {
  assetPrefixStatsToBucketRows,
  sortedEntryDateRows,
} from "./utils";
import { fmtAnalysisTimestampEt, fmtMoney, fmtPct } from "./formatting";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";

export const AssetPrefixSection = memo(function AssetPrefixSection({
  model,
}: {
  model: CliPrintModel;
}) {
  const [window, setWindow] = useState<AssetPrefixWindow>("allTime");
  const [sort, setSort] = useState<EntryDateSort>("pnl");
  const raw =
    window === "allTime" ? model.byAssetPrefix : model.byAssetPrefixLast14Days;
  const meta = model.assetPrefixLast14DaysMeta;

  const bucketRows = useMemo(() => assetPrefixStatsToBucketRows(raw), [raw]);
  const sorted = useMemo(
    () => sortedEntryDateRows(bucketRows, sort),
    [bucketRows, sort],
  );

  return (
    <CollapsibleSection title="By asset prefix">
      <View style={styles.rankByRow}>
        <Text style={styles.rankByLabel}>Window</Text>
        <View style={styles.rankChips}>
          <HapticPressable
            onPress={() => setWindow("allTime")}
            style={[
              styles.rankChip,
              window === "allTime" && styles.rankChipActive,
            ]}
          >
            <Text
              style={[
                styles.rankChipText,
                window === "allTime" && styles.rankChipTextActive,
              ]}
            >
              All time
            </Text>
          </HapticPressable>
          <HapticPressable
            onPress={() => setWindow("last14")}
            style={[
              styles.rankChip,
              window === "last14" && styles.rankChipActive,
            ]}
          >
            <Text
              style={[
                styles.rankChipText,
                window === "last14" && styles.rankChipTextActive,
              ]}
            >
              Last 14 days
            </Text>
          </HapticPressable>
        </View>
      </View>
      {window === "last14" ? (
        <Text style={styles.meta}>
          Window ≥ {fmtAnalysisTimestampEt(meta.entryCreatedAtGte)} · as of{" "}
          {fmtAnalysisTimestampEt(meta.asOf)} · {meta.settledTradesInWindow}{" "}
          settled in window
        </Text>
      ) : null}
      {!raw.length ? (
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

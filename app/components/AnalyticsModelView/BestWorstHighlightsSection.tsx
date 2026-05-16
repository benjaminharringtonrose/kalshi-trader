import React, { memo, useState } from "react";
import { View, Text } from "react-native";
import type { TradeHighlight } from "@kalshi/cli-trade-analysis";
import HapticPressable from "../HapticPressable/HapticPressable";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import { fmtMoney } from "./formatting";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";

export const BestWorstHighlightsSection = memo(
  function BestWorstHighlightsSection({
    best5,
    worst5,
  }: {
    best5: TradeHighlight[];
    worst5: TradeHighlight[];
  }) {
    const [mode, setMode] = useState<"best" | "worst">("best");
    const bothEmpty = !best5.length && !worst5.length;
    const items = mode === "best" ? best5 : worst5;

    return (
      <CollapsibleSection title="Best / worst 5 (by P&amp;L)">
        {bothEmpty ? (
          <Text style={styles.muted}>No highlight trades in this dataset.</Text>
        ) : (
          <>
            <View style={styles.rankByRow}>
              <Text style={styles.rankByLabel}>Show</Text>
              <View style={styles.rankChips}>
                <HapticPressable
                  onPress={() => setMode("best")}
                  style={[
                    styles.rankChip,
                    mode === "best" && styles.rankChipActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.rankChipText,
                      mode === "best" && styles.rankChipTextActive,
                    ]}
                  >
                    Best 5
                  </Text>
                </HapticPressable>
                <HapticPressable
                  onPress={() => setMode("worst")}
                  style={[
                    styles.rankChip,
                    mode === "worst" && styles.rankChipActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.rankChipText,
                      mode === "worst" && styles.rankChipTextActive,
                    ]}
                  >
                    Worst 5
                  </Text>
                </HapticPressable>
              </View>
            </View>
            {items.length === 0 ? (
              <Text style={styles.muted}>No trades in this list.</Text>
            ) : (
              <>
                <View style={styles.tableHeader}>
                  <Text style={[styles.th, styles.thBucket]}>Bucket</Text>
                  <Text style={styles.th}>N</Text>
                  <Text style={styles.th}>Win%</Text>
                  <Text style={styles.th}>P&amp;L</Text>
                  <Text style={styles.th}>Avg edge</Text>
                </View>
                {items.map((h) => (
                  <View key={h.id} style={styles.tableRow}>
                    <Text
                      style={[styles.td, styles.tdBucket]}
                      numberOfLines={1}
                    >
                      {h.ticker}
                    </Text>
                    <Text style={styles.td}>1</Text>
                    <Text style={styles.td}>—</Text>
                    <Text
                      style={[
                        styles.td,
                        styles.tableCellPnl,
                        pnlColorStyle(h.pnl),
                      ]}
                    >
                      {fmtMoney(h.pnl)}
                    </Text>
                    <Text style={styles.td}>{h.edgePct.toFixed(1)}%</Text>
                  </View>
                ))}
              </>
            )}
          </>
        )}
      </CollapsibleSection>
    );
  },
);

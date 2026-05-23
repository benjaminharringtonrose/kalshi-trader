import React, { memo, useMemo } from "react";
import { View, Text } from "react-native";
import type { TradeRecord } from "../../utils/types";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import { fmtMoney, fmtPct } from "./formatting";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";
import { tradeLegLabel } from "./utils";

export const AiDrivenTradesSection = memo(function AiDrivenTradesSection({
  trades,
}: {
  trades: TradeRecord[];
}) {
  const aiDriven = useMemo(
    () =>
      trades
        .filter(
          (t) =>
            t.aiDecisionUsed === true ||
            t.aiDecisionMultiplierApplied === true,
        )
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
    [trades],
  );

  return (
    <CollapsibleSection title="AI-driven trades">
      {aiDriven.length === 0 ? (
        <Text style={styles.muted}>No AI-driven trades in this dataset.</Text>
      ) : (
        <>
          <View style={styles.tableHeader}>
            <Text style={[styles.th, styles.thBucket]}>Ticker</Text>
            <Text style={styles.th}>Leg</Text>
            <Text style={styles.th}>Pred %</Text>
            <Text style={styles.th}>Status</Text>
            <Text style={styles.th}>P&amp;L</Text>
          </View>
          {aiDriven.map((t) => (
            <View key={t.id} style={styles.tableRow}>
              <Text style={[styles.td, styles.tdBucket]} numberOfLines={1}>
                {t.ticker}
              </Text>
              <Text style={styles.td}>{tradeLegLabel(t)}</Text>
              <Text style={styles.td}>
                {t.aiPredWinProb != null ? fmtPct(t.aiPredWinProb) : "—"}
              </Text>
              <Text style={styles.td}>{t.status.toUpperCase()}</Text>
              <Text
                style={[
                  styles.td,
                  styles.tableCellPnl,
                  ...(t.pnl != null ? [pnlColorStyle(t.pnl)] : []),
                ]}
              >
                {t.pnl != null ? fmtMoney(t.pnl) : "—"}
              </Text>
            </View>
          ))}
        </>
      )}
    </CollapsibleSection>
  );
});

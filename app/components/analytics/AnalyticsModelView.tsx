import React from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import {
  fmtMoney,
  pct,
  type CliPrintModel,
  type TradeHighlight,
} from "@kalshi/cli-trade-analysis";
import AnalyticsCard from "./AnalyticsCard";
import { BucketTable, RankedTable } from "./AnalyticsTables";

function StatLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statLine}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function HighlightBlock({
  label,
  trades,
  positive,
}: {
  label: string;
  trades: TradeHighlight[];
  positive: boolean;
}) {
  if (trades.length === 0) return null;
  const color = positive ? "#10b981" : "#ef4444";
  return (
    <View style={styles.highlightBlock}>
      <Text style={styles.highlightTitle}>{label}</Text>
      {trades.map((t, i) => {
        const ep =
          t.effectiveEntryPrice !== null
            ? `  entry~${t.effectiveEntryPrice.toFixed(2)}`
            : "";
        return (
          <View key={`${t.ticker}-${i}`} style={styles.highlightRow}>
            <Text style={[styles.highlightPnl, { color }]}>{fmtMoney(t.pnl)}</Text>
            <Text style={styles.highlightMeta} selectable>
              {`  edge ${t.edgePct.toFixed(1)}%${ep}  fee ${fmtMoney(t.totalFees)}  `}
            </Text>
            <Text style={styles.highlightTicker} numberOfLines={1} selectable>
              {t.ticker.slice(0, 44)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function PrefixTable({
  title,
  rows,
  subtitle,
}: {
  title: string;
  rows: Array<{
    prefix: string;
    count: number;
    winRate: number;
    totalPnl: number;
  }>;
  subtitle?: string;
}) {
  return (
    <View style={styles.prefixBlock}>
      <Text style={styles.prefixTitle}>{title}</Text>
      {subtitle ? <Text style={styles.prefixSubtitle}>{subtitle}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator nestedScrollEnabled>
        <View style={{ minWidth: 360 }}>
          <View style={[styles.prefixRow, styles.prefixHeader]}>
            <Text style={[styles.prefixCell, styles.prefixPrefix]}>Prefix</Text>
            <Text style={[styles.prefixCell, styles.prefixNum]}>n</Text>
            <Text style={[styles.prefixCell, styles.prefixNum]}>Win%</Text>
            <Text style={[styles.prefixCell, styles.prefixNum]}>P&amp;L</Text>
          </View>
          {rows.map((r) => (
            <View key={r.prefix} style={styles.prefixRow}>
              <Text style={[styles.prefixCell, styles.prefixPrefix]}>
                {r.prefix}
              </Text>
              <Text style={[styles.prefixCell, styles.prefixNum]}>
                {r.count}
              </Text>
              <Text style={[styles.prefixCell, styles.prefixNum]}>
                {pct(r.winRate)}
              </Text>
              <Text
                style={[
                  styles.prefixCell,
                  styles.prefixNum,
                  r.totalPnl >= 0 ? styles.pnlPos : styles.pnlNeg,
                ]}
              >
                {fmtMoney(r.totalPnl)}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

export default function AnalyticsModelView({ model }: { model: CliPrintModel }) {
  const statusEntries = Object.entries(model.summary.byStatus).sort(
    (a, b) => b[1] - a[1],
  );
  const s = model.settled;

  return (
    <View style={styles.stack}>
      <AnalyticsCard
        title="DATA SOURCE"
        subtitle={`Project ${model.projectId} · ${model.summary.totalDocuments} documents`}
      >
        <Text style={styles.metaLine}>Analysis snapshot (in-app)</Text>
      </AnalyticsCard>

      <AnalyticsCard title="BY STATUS">
        {statusEntries.map(([k, v]) => (
          <StatLine key={k} label={k} value={String(v)} />
        ))}
      </AnalyticsCard>

      <AnalyticsCard title="SETTLED PERFORMANCE">
        {!s ? (
          <Text style={styles.empty}>No settled trades with P&amp;L.</Text>
        ) : (
          <>
            <StatLine label="Count" value={String(s.count)} />
            <StatLine
              label="W / L / flat"
              value={`${s.wins} / ${s.losses} / ${s.flat}`}
            />
            <StatLine label="Win rate" value={pct(s.winRate)} />
            <StatLine label="Total P&amp;L" value={fmtMoney(s.totalPnl)} />
            <StatLine label="Avg / trade" value={fmtMoney(s.avgPnl)} />
            <StatLine
              label="Fees"
              value={`${fmtMoney(s.totalFees)} (${pct(s.feeToCostRatio)} of gross cost)`}
            />
            <StatLine
              label="Avg edge (reported)"
              value={`${s.avgEdgePct.toFixed(2)}%`}
            />
            <StatLine
              label="Avg win · loss"
              value={`${fmtMoney(s.avgWin)} · ${fmtMoney(s.avgLoss)}`}
            />
            {(s.avgEdgeWinners !== null || s.avgEdgeLosers !== null) && (
              <StatLine
                label="Edge winners · losers"
                value={`${s.avgEdgeWinners?.toFixed(2) ?? "—"}% · ${s.avgEdgeLosers?.toFixed(2) ?? "—"}%`}
              />
            )}
            <HighlightBlock
              label="Worst 5 (settled)"
              trades={s.worst5}
              positive={false}
            />
            <HighlightBlock
              label="Best 5 (settled)"
              trades={s.best5}
              positive
            />

            <BucketTable
              title="By reported edge % (settled)"
              rows={model.buckets.byReportedEdgePct}
            />
            {model.edgeHighLowNote ? (
              <Text style={styles.edgeNote}>Note: {model.edgeHighLowNote}</Text>
            ) : null}
            <BucketTable
              title="By effective entry price (settled)"
              rows={model.buckets.byEffectiveEntryPrice}
            />
            <BucketTable
              title="By time to market close at entry (settled)"
              rows={model.buckets.byTimeToCloseAtEntry}
            />
            <BucketTable
              title="By entry hour (ET, settled)"
              rows={model.buckets.byEntryHourEt}
            />
            <BucketTable
              title="By entry hour-of-day ET (settled)"
              rows={model.buckets.byEntryHourOfDayEt}
            />
            {model.entryHourOfDayEtRankings ? (
              <>
                <RankedTable
                  title="Entry hour-of-day ET — ranked by trade count"
                  rows={model.entryHourOfDayEtRankings.byTradeCount}
                  bucketColumnLabel="Hour (ET)"
                />
                <RankedTable
                  title="Entry hour-of-day ET — ranked by total P&amp;L (best → worst)"
                  rows={model.entryHourOfDayEtRankings.byTotalPnlDesc}
                  bucketColumnLabel="Hour (ET)"
                />
              </>
            ) : null}
            <BucketTable
              title="By entry day-of-week ET (settled)"
              rows={model.buckets.byEntryDayOfWeekEt}
            />
            {model.entryDayOfWeekEtRankings ? (
              <>
                <RankedTable
                  title="Entry day-of-week ET — most trades first"
                  rows={model.entryDayOfWeekEtRankings.mostTradesFirst}
                  bucketColumnLabel="Day (ET)"
                />
                <RankedTable
                  title="Entry day-of-week ET — least trades first"
                  rows={model.entryDayOfWeekEtRankings.leastTradesFirst}
                  bucketColumnLabel="Day (ET)"
                />
              </>
            ) : null}
            <BucketTable
              title="By entry date ET (settled)"
              rows={model.buckets.byEntryDateEt}
            />

            <PrefixTable
              title="By asset prefix (settled, best → worst P&amp;L)"
              rows={model.byAssetPrefix}
            />

            {model.assetPrefixLast14DaysMeta.settledTradesInWindow === 0 ? (
              <View style={styles.prefixBlock}>
                <Text style={styles.prefixTitle}>
                  By asset prefix — last 14 days (entry time)
                </Text>
                <Text style={styles.prefixSubtitle}>
                  Entry createdAt ≥{" "}
                  {model.assetPrefixLast14DaysMeta.entryCreatedAtGte} (as of{" "}
                  {model.assetPrefixLast14DaysMeta.asOf})
                </Text>
                <Text style={styles.empty14}>
                  No settled trades with entry in the last 14 days.
                </Text>
              </View>
            ) : (
              <PrefixTable
                title="By asset prefix — last 14 days (entry time)"
                subtitle={`Entry createdAt ≥ ${model.assetPrefixLast14DaysMeta.entryCreatedAtGte} (as of ${model.assetPrefixLast14DaysMeta.asOf})`}
                rows={model.byAssetPrefixLast14Days}
              />
            )}
          </>
        )}
      </AnalyticsCard>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
  },
  statLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#374151",
  },
  statLabel: {
    color: "#9ca3af",
    fontSize: 11,
    fontFamily: "monospace",
    flexShrink: 0,
  },
  statValue: {
    color: "#e5e7eb",
    fontSize: 11,
    fontFamily: "monospace",
    flex: 1,
    textAlign: "right",
  },
  metaLine: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
  },
  empty: {
    color: "#6b7280",
    fontSize: 12,
    fontFamily: "monospace",
    fontStyle: "italic",
  },
  empty14: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
    marginTop: 8,
    fontStyle: "italic",
  },
  edgeNote: {
    color: "#fbbf24",
    fontSize: 10,
    fontFamily: "monospace",
    marginTop: 8,
    marginBottom: 4,
  },
  highlightBlock: {
    marginTop: 12,
  },
  highlightTitle: {
    color: "#9ca3af",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 6,
  },
  highlightRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    marginBottom: 4,
    gap: 0,
  },
  highlightPnl: {
    fontSize: 10,
    fontFamily: "monospace",
    fontWeight: "700",
  },
  highlightMeta: {
    color: "#9ca3af",
    fontSize: 10,
    fontFamily: "monospace",
  },
  highlightTicker: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
    flex: 1,
  },
  prefixBlock: {
    marginTop: 14,
  },
  prefixTitle: {
    color: "#d1d5db",
    fontSize: 11,
    fontFamily: "monospace",
    fontWeight: "600",
    marginBottom: 4,
  },
  prefixSubtitle: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 8,
  },
  prefixRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#374151",
    gap: 8,
  },
  prefixHeader: {
    backgroundColor: "#1f2937",
    paddingVertical: 6,
  },
  prefixCell: {
    fontSize: 10,
    fontFamily: "monospace",
    color: "#d1d5db",
  },
  prefixPrefix: {
    width: 88,
  },
  prefixNum: {
    width: 72,
    textAlign: "right",
  },
  pnlPos: {
    color: "#10b981",
  },
  pnlNeg: {
    color: "#ef4444",
  },
});

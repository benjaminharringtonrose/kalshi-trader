import React from "react";
import { View, Text, StyleSheet } from "react-native";
import type { CliPrintModel, TradeHighlight } from "@kalshi/cli-trade-analysis";

function fmtMoney(n: number) {
  const sign = n >= 0 ? "+" : "";
  return `${sign}$${n.toFixed(2)}`;
}

function fmtPct(n: number) {
  return `${(n * 100).toFixed(1)}%`;
}

function SectionTitle({ children }: { children: string }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

function MetricRow({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <View style={styles.metricRow}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function BucketTable({
  title,
  rows,
  showAvgEdge,
}: {
  title: string;
  rows: CliPrintModel["buckets"]["byReportedEdgePct"];
  showAvgEdge?: boolean;
}) {
  if (!rows.length) return null;
  return (
    <View style={styles.card}>
      <SectionTitle>{title}</SectionTitle>
      <View style={styles.tableHeader}>
        <Text style={[styles.th, styles.thBucket]}>Bucket</Text>
        <Text style={styles.th}>N</Text>
        <Text style={styles.th}>Win%</Text>
        <Text style={styles.th}>P&amp;L</Text>
        {showAvgEdge ? <Text style={styles.th}>Avg edge</Text> : null}
      </View>
      {rows.map((r) => (
        <View key={r.bucket} style={styles.tableRow}>
          <Text style={[styles.td, styles.tdBucket]} numberOfLines={1}>
            {r.bucket}
          </Text>
          <Text style={styles.td}>{r.count}</Text>
          <Text style={styles.td}>{fmtPct(r.winRate)}</Text>
          <Text style={[styles.td, r.totalPnl < 0 && styles.negative]}>
            {fmtMoney(r.totalPnl)}
          </Text>
          {showAvgEdge ? (
            <Text style={styles.td}>{r.avgEdgePct.toFixed(1)}%</Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function HighlightList({
  title,
  items,
}: {
  title: string;
  items: TradeHighlight[];
}) {
  if (!items.length) return null;
  return (
    <View style={styles.card}>
      <SectionTitle>{title}</SectionTitle>
      {items.map((h) => (
        <View key={h.id} style={styles.highlightRow}>
          <Text style={styles.highlightTicker} numberOfLines={1}>
            {h.ticker}
          </Text>
          <Text
            style={[
              styles.highlightPnl,
              h.pnl >= 0 ? styles.positive : styles.negative,
            ]}
          >
            {fmtMoney(h.pnl)}
          </Text>
          <Text style={styles.highlightMeta}>
            edge {h.edgePct.toFixed(1)}%
          </Text>
        </View>
      ))}
    </View>
  );
}

export default function AnalyticsModelView({ model }: { model: CliPrintModel }) {
  const s = model.settled;

  return (
    <View>
      <View style={styles.card}>
        <SectionTitle>SUMMARY</SectionTitle>
        <Text style={styles.meta}>
          Generated {model.generatedAt} · {model.projectId} · {model.outputPath}
        </Text>
        <MetricRow
          label="Documents"
          value={model.summary.totalDocuments}
        />
        {Object.entries(model.summary.byStatus).map(([k, v]) => (
          <MetricRow key={k} label={`Status: ${k}`} value={v} />
        ))}
      </View>

      {s ? (
        <View style={styles.card}>
          <SectionTitle>SETTLED</SectionTitle>
          <MetricRow label="Count" value={s.count} />
          <MetricRow label="W / L / flat" value={`${s.wins} / ${s.losses} / ${s.flat}`} />
          <MetricRow label="Win rate" value={fmtPct(s.winRate)} />
          <MetricRow label="Total P&amp;L" value={fmtMoney(s.totalPnl)} />
          <MetricRow label="Avg P&amp;L" value={fmtMoney(s.avgPnl)} />
          <MetricRow label="Total fees" value={`$${s.totalFees.toFixed(2)}`} />
          <MetricRow label="Total cost" value={`$${s.totalCost.toFixed(2)}`} />
          <MetricRow
            label="Fee / cost"
            value={fmtPct(s.feeToCostRatio)}
          />
          <MetricRow label="Avg edge %" value={`${s.avgEdgePct.toFixed(1)}%`} />
          <MetricRow label="Avg win" value={fmtMoney(s.avgWin)} />
          <MetricRow label="Avg loss" value={fmtMoney(s.avgLoss)} />
          {s.avgEdgeWinners != null ? (
            <MetricRow
              label="Avg edge (winners)"
              value={`${s.avgEdgeWinners.toFixed(1)}%`}
            />
          ) : null}
          {s.avgEdgeLosers != null ? (
            <MetricRow
              label="Avg edge (losers)"
              value={`${s.avgEdgeLosers.toFixed(1)}%`}
            />
          ) : null}
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.muted}>No settled trades in dataset.</Text>
        </View>
      )}

      {s ? (
        <>
          <HighlightList title="Best 5 (by P&amp;L)" items={s.best5} />
          <HighlightList title="Worst 5 (by P&amp;L)" items={s.worst5} />
        </>
      ) : null}

      {model.edgeHighLowNote ? (
        <View style={styles.card}>
          <Text style={styles.note}>{model.edgeHighLowNote}</Text>
        </View>
      ) : null}

      <BucketTable
        title="By reported edge %"
        rows={model.buckets.byReportedEdgePct}
        showAvgEdge
      />
      <BucketTable
        title="By effective entry price"
        rows={model.buckets.byEffectiveEntryPrice}
      />
      <BucketTable
        title="By time to close at entry"
        rows={model.buckets.byTimeToCloseAtEntry}
      />
      <BucketTable
        title="By entry hour (ET)"
        rows={model.buckets.byEntryHourEt}
      />
      <BucketTable
        title="By entry hour of day (ET)"
        rows={model.buckets.byEntryHourOfDayEt}
      />
      <BucketTable
        title="By entry day of week (ET)"
        rows={model.buckets.byEntryDayOfWeekEt}
      />
      <BucketTable
        title="By entry date (ET)"
        rows={model.buckets.byEntryDateEt}
      />

      {model.entryHourOfDayEtRankings ? (
        <View style={styles.card}>
          <SectionTitle>Entry hour rankings (ET)</SectionTitle>
          <Text style={styles.subheading}>By trade count</Text>
          {model.entryHourOfDayEtRankings.byTradeCount.slice(0, 8).map((r) => (
            <Text key={`c-${r.bucket}`} style={styles.rankLine}>
              #{r.rank} {r.bucket}: {r.count} trades · {fmtPct(r.winRate)} P&amp;L{" "}
              {fmtMoney(r.totalPnl)} ({fmtPct(r.pctOfSettled)} of settled)
            </Text>
          ))}
          <Text style={styles.subheading}>By total P&amp;L</Text>
          {model.entryHourOfDayEtRankings.byTotalPnlDesc
            .slice(0, 8)
            .map((r) => (
              <Text key={`p-${r.bucket}`} style={styles.rankLine}>
                {r.bucket}: {fmtMoney(r.totalPnl)} · {r.count} trades ·{" "}
                {fmtPct(r.winRate)}
              </Text>
            ))}
        </View>
      ) : null}

      {model.entryDayOfWeekEtRankings ? (
        <View style={styles.card}>
          <SectionTitle>Day of week (ET)</SectionTitle>
          <Text style={styles.subheading}>Most trades first</Text>
          {model.entryDayOfWeekEtRankings.mostTradesFirst.map((r) => (
            <Text key={`m-${r.bucket}`} style={styles.rankLine}>
              {r.bucket}: {r.count} · {fmtPct(r.winRate)} · {fmtMoney(r.totalPnl)}
            </Text>
          ))}
          <Text style={styles.subheading}>Least trades first</Text>
          {model.entryDayOfWeekEtRankings.leastTradesFirst.map((r) => (
            <Text key={`l-${r.bucket}`} style={styles.rankLine}>
              {r.bucket}: {r.count} · {fmtPct(r.winRate)} · {fmtMoney(r.totalPnl)}
            </Text>
          ))}
        </View>
      ) : null}

      <View style={styles.card}>
        <SectionTitle>By asset prefix (all time)</SectionTitle>
        {model.byAssetPrefix.map((a) => (
          <Text key={a.prefix} style={styles.assetLine}>
            {a.prefix}: {a.count} · {fmtPct(a.winRate)} · {fmtMoney(a.totalPnl)}
          </Text>
        ))}
      </View>

      <View style={styles.card}>
        <SectionTitle>By asset prefix (last 14 days)</SectionTitle>
        <Text style={styles.meta}>
          Window ≥ {model.assetPrefixLast14DaysMeta.entryCreatedAtGte} · as of{" "}
          {model.assetPrefixLast14DaysMeta.asOf} ·{" "}
          {model.assetPrefixLast14DaysMeta.settledTradesInWindow} settled in
          window
        </Text>
        {model.byAssetPrefixLast14Days.map((a) => (
          <Text key={a.prefix} style={styles.assetLine}>
            {a.prefix}: {a.count} · {fmtPct(a.winRate)} · {fmtMoney(a.totalPnl)}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#111827",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#1f2937",
    marginBottom: 12,
  },
  sectionTitle: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
    marginBottom: 8,
    letterSpacing: 1,
  },
  subheading: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
    marginTop: 8,
    marginBottom: 4,
  },
  meta: {
    color: "#6b7280",
    fontSize: 9,
    fontFamily: "monospace",
    marginBottom: 8,
  },
  muted: {
    color: "#6b7280",
    fontSize: 12,
    fontFamily: "monospace",
  },
  note: {
    color: "#d1d5db",
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 16,
  },
  metricRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 4,
  },
  metricLabel: {
    color: "#9ca3af",
    fontSize: 11,
    fontFamily: "monospace",
    flex: 1,
  },
  metricValue: {
    color: "#e5e7eb",
    fontSize: 11,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#374151",
    paddingBottom: 4,
    marginBottom: 4,
    gap: 4,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 3,
    gap: 4,
  },
  th: {
    color: "#6b7280",
    fontSize: 9,
    fontFamily: "monospace",
    width: 56,
    textAlign: "right",
  },
  thBucket: {
    flex: 1,
    width: undefined,
    textAlign: "left",
  },
  td: {
    color: "#e5e7eb",
    fontSize: 10,
    fontFamily: "monospace",
    width: 56,
    textAlign: "right",
  },
  tdBucket: {
    flex: 1,
    width: undefined,
    textAlign: "left",
  },
  negative: {
    color: "#f87171",
  },
  positive: {
    color: "#34d399",
  },
  highlightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
    flexWrap: "wrap",
  },
  highlightTicker: {
    color: "#e5e7eb",
    fontSize: 11,
    fontFamily: "monospace",
    flex: 1,
    minWidth: 120,
  },
  highlightPnl: {
    fontSize: 11,
    fontFamily: "monospace",
    fontWeight: "700",
  },
  highlightMeta: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
  },
  rankLine: {
    color: "#d1d5db",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 4,
  },
  assetLine: {
    color: "#d1d5db",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 4,
  },
});

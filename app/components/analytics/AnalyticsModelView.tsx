import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import type {
  BucketRow,
  CliPrintModel,
  TradeHighlight,
} from "@kalshi/cli-trade-analysis";
import HapticPressable from "../HapticPressable";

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

/** Report order = CLI / table order; metrics = resort by column. */
type ReportOrderSort = "report" | "trades" | "pnl" | "winRate";

function sortedBucketRows(rows: BucketRow[], sort: ReportOrderSort): BucketRow[] {
  if (sort === "report") return rows;
  const copy = [...rows];
  if (sort === "trades") copy.sort((a, b) => b.count - a.count);
  else if (sort === "pnl") copy.sort((a, b) => b.totalPnl - a.totalPnl);
  else copy.sort((a, b) => b.winRate - a.winRate);
  return copy;
}

function bucketSortOptions(orderChipLabel: string) {
  return [
    { key: "report" as const, label: orderChipLabel },
    { key: "trades" as const, label: "Trades" },
    { key: "pnl" as const, label: "P&L" },
    { key: "winRate" as const, label: "Win %" },
  ];
}

/** Bucket table with Rank by: report order vs N / P&amp;L / win rate. */
function RankableBucketTable({
  title,
  rows,
  showAvgEdge,
  orderChipLabel = "Bucket",
}: {
  title: string;
  rows: BucketRow[];
  showAvgEdge?: boolean;
  /** First chip label (e.g. &quot;Hour&quot; for hour-of-day buckets). */
  orderChipLabel?: string;
}) {
  const [sort, setSort] = useState<ReportOrderSort>("report");
  const options = useMemo(
    () => bucketSortOptions(orderChipLabel),
    [orderChipLabel],
  );
  const sorted = useMemo(
    () => sortedBucketRows(rows, sort),
    [rows, sort],
  );

  if (!rows.length) return null;

  return (
    <View style={styles.card}>
      <SectionTitle>{title}</SectionTitle>
      <View style={styles.rankByRow}>
        <Text style={styles.rankByLabel}>Rank by</Text>
        <View style={styles.rankChips}>
          {options.map(({ key, label }) => (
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

function HourOfDayBucketTable({ rows }: { rows: BucketRow[] }) {
  return (
    <RankableBucketTable
      title="By entry hour of day (ET)"
      rows={rows}
      orderChipLabel="Hour"
    />
  );
}

type EntryDateSort = "date" | "trades" | "pnl" | "winRate";

const ENTRY_DATE_SORT_OPTIONS: {
  key: EntryDateSort;
  label: string;
}[] = [
  { key: "date", label: "Date" },
  { key: "trades", label: "Trades" },
  { key: "pnl", label: "P&L" },
  { key: "winRate", label: "Win %" },
];

function sortedEntryDateRows(rows: BucketRow[], sort: EntryDateSort): BucketRow[] {
  if (sort === "date") {
    return [...rows].sort((a, b) => a.bucket.localeCompare(b.bucket));
  }
  return sortedBucketRows(rows, sort);
}

/** Entry date (ET) bucket table with “Rank by” controls. */
function EntryDateBucketTable({ rows }: { rows: BucketRow[] }) {
  const [sort, setSort] = useState<EntryDateSort>("date");
  const sorted = useMemo(
    () => sortedEntryDateRows(rows, sort),
    [rows, sort],
  );

  if (!rows.length) return null;

  return (
    <View style={styles.card}>
      <SectionTitle>By entry date (ET)</SectionTitle>
      <View style={styles.rankByRow}>
        <Text style={styles.rankByLabel}>Rank by</Text>
        <View style={styles.rankChips}>
          {ENTRY_DATE_SORT_OPTIONS.map(({ key, label }) => (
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
          <Text style={[styles.td, r.totalPnl < 0 && styles.negative]}>
            {fmtMoney(r.totalPnl)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Matches `cli-trade-analysis` DAY_OF_WEEK_ORDER_ET (Monday → Sunday). */
const DAY_OF_WEEK_ORDER_ET = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

type DayOfWeekSort = "day" | "trades" | "pnl" | "winRate";

const DAY_OF_WEEK_SORT_OPTIONS: {
  key: DayOfWeekSort;
  label: string;
}[] = [
  { key: "day", label: "Day" },
  { key: "trades", label: "Trades" },
  { key: "pnl", label: "P&L" },
  { key: "winRate", label: "Win %" },
];

function dayOfWeekOrderIndex(bucket: string): number {
  const i = (
    DAY_OF_WEEK_ORDER_ET as readonly string[]
  ).indexOf(bucket);
  return i >= 0 ? i : 999;
}

function sortedDayOfWeekRows(rows: BucketRow[], sort: DayOfWeekSort): BucketRow[] {
  if (sort === "day") {
    return [...rows].sort(
      (a, b) => dayOfWeekOrderIndex(a.bucket) - dayOfWeekOrderIndex(b.bucket),
    );
  }
  return sortedBucketRows(rows, sort);
}

/** Entry day of week (ET) bucket table with “Rank by” controls. */
function DayOfWeekBucketTable({ rows }: { rows: BucketRow[] }) {
  const [sort, setSort] = useState<DayOfWeekSort>("day");
  const sorted = useMemo(
    () => sortedDayOfWeekRows(rows, sort),
    [rows, sort],
  );

  if (!rows.length) return null;

  return (
    <View style={styles.card}>
      <SectionTitle>By entry day of week (ET)</SectionTitle>
      <View style={styles.rankByRow}>
        <Text style={styles.rankByLabel}>Rank by</Text>
        <View style={styles.rankChips}>
          {DAY_OF_WEEK_SORT_OPTIONS.map(({ key, label }) => (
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
          <Text style={[styles.td, r.totalPnl < 0 && styles.negative]}>
            {fmtMoney(r.totalPnl)}
          </Text>
        </View>
      ))}
    </View>
  );
}

type AssetPrefixWindow = "allTime" | "last14";

function AssetPrefixSection({ model }: { model: CliPrintModel }) {
  const [window, setWindow] = useState<AssetPrefixWindow>("allTime");
  const rows =
    window === "allTime"
      ? model.byAssetPrefix
      : model.byAssetPrefixLast14Days;
  const meta = model.assetPrefixLast14DaysMeta;

  return (
    <View style={styles.card}>
      <SectionTitle>By asset prefix</SectionTitle>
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
          Window ≥ {meta.entryCreatedAtGte} · as of {meta.asOf} ·{" "}
          {meta.settledTradesInWindow} settled in window
        </Text>
      ) : null}
      {rows.length === 0 ? (
        <Text style={styles.muted}>No settled trades in this window.</Text>
      ) : (
        rows.map((a) => (
          <Text key={a.prefix} style={styles.assetLine}>
            {a.prefix}: {a.count} · {fmtPct(a.winRate)} · {fmtMoney(a.totalPnl)}
          </Text>
        ))
      )}
    </View>
  );
}

function BestWorstHighlightsSection({
  best5,
  worst5,
}: {
  best5: TradeHighlight[];
  worst5: TradeHighlight[];
}) {
  const [mode, setMode] = useState<"best" | "worst">("best");
  if (!best5.length && !worst5.length) return null;

  const items = mode === "best" ? best5 : worst5;

  return (
    <View style={styles.card}>
      <SectionTitle>Best / worst 5 (by P&amp;L)</SectionTitle>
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
        items.map((h) => (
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
        ))
      )}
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
        <BestWorstHighlightsSection best5={s.best5} worst5={s.worst5} />
      ) : null}

      <RankableBucketTable
        title="By reported edge %"
        rows={model.buckets.byReportedEdgePct}
        showAvgEdge
      />
      <RankableBucketTable
        title="By effective entry price"
        rows={model.buckets.byEffectiveEntryPrice}
      />
      <RankableBucketTable
        title="By time to close at entry"
        rows={model.buckets.byTimeToCloseAtEntry}
      />
      <RankableBucketTable
        title="By entry hour (ET)"
        rows={model.buckets.byEntryHourEt}
      />
      <HourOfDayBucketTable rows={model.buckets.byEntryHourOfDayEt} />
      <DayOfWeekBucketTable rows={model.buckets.byEntryDayOfWeekEt} />
      <EntryDateBucketTable rows={model.buckets.byEntryDateEt} />

      <AssetPrefixSection model={model} />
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
  assetLine: {
    color: "#d1d5db",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 4,
  },
  rankByRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 10,
  },
  rankByLabel: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  rankChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  rankChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#374151",
    backgroundColor: "#1f2937",
  },
  rankChipActive: {
    borderColor: "#a5b4fc",
    backgroundColor: "rgba(165, 180, 252, 0.12)",
  },
  rankChipText: {
    color: "#9ca3af",
    fontSize: 10,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  rankChipTextActive: {
    color: "#c7d2fe",
  },
});

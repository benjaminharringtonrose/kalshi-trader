import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Platform,
  Alert as RNAlert,
} from "react-native";
import type {
  BucketRow,
  CliPrintModel,
  TradeHighlight,
} from "@kalshi/cli-trade-analysis";
import HapticPressable from "../HapticPressable";
import CollapsibleSection from "./CollapsibleSection";
import ActionButton from "../ActionButton";
import type { AiModelStatus, TradeRecord } from "../../lib/types";
import {
  brierScore,
  computeConfusion,
  computeConfusionPnl,
  prAucLoss,
  confidenceThresholdSweepGrid,
  thresholdSweep,
  toAiScoredTrades,
  type ThresholdSweepRow,
} from "../../lib/aiMetrics";
import { useSendCommandMutation } from "../../store/commandsApi";
import AiLossAnalysisSection from "./AiLossAnalysisSection";
import { theme } from "../../lib/theme";

function fmtMoney(n: number) {
  const sign = n >= 0 ? "+" : "";
  return `${sign}$${Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtCurrency(n: number) {
  return `$${Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtPct(n: number) {
  return `${(n * 100).toFixed(1)}%`;
}

function fmtDateTime(dateText: string) {
  const date = new Date(dateText);
  if (!Number.isFinite(date.getTime())) return dateText;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Matches backend defaults when runtime config is unavailable. */
const DEFAULT_AI_LOWER_BOUND = 0.45;
const DEFAULT_AI_UPPER_BOUND = 0.95;
const DEFAULT_AI_DECISION_THRESHOLD = 0.68;

/** True if the model would have suggested taking this trade (same idea as the live gate). */
function aiWouldTakeTrade(
  t: TradeRecord,
  lowerBound: number,
  upperBound: number,
  threshold: number,
): boolean {
  if (t.aiPredLabel === "win") return true;
  if (t.aiPredLabel === "loss") return false;
  const p = t.aiPredWinProb ?? 0;
  const inRange = p >= lowerBound && p <= upperBound;
  if (!inRange) return true;
  return p >= threshold;
}

/** Counterfactual P&L: include realized P&L only when the model would have taken the trade; otherwise 0 (skipped). */
function trustSuggestionPnl(
  rows: TradeRecord[],
  lowerBound: number,
  upperBound: number,
  threshold: number,
): number {
  return rows.reduce((sum, t) => {
    const pnl = t.pnl ?? 0;
    return sum + (aiWouldTakeTrade(t, lowerBound, upperBound, threshold) ? pnl : 0);
  }, 0);
}

const ENTRY_DATE_SHORT_WEEKDAYS = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
];
const ENTRY_DATE_SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Buckets are `YYYY-MM-DD` civil entry dates (ET). Show as e.g. `Wed, Apr 9, 2026`.
 */
function formatEntryDateEtDisplay(bucket: string): string {
  if (bucket === "unknown") return "Unknown";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bucket.trim());
  if (!m) return bucket;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (
    !Number.isInteger(y) ||
    !Number.isInteger(mo) ||
    mo < 1 ||
    mo > 12 ||
    !Number.isInteger(d) ||
    d < 1 ||
    d > 31
  ) {
    return bucket;
  }
  const utc = Date.UTC(y, mo - 1, d);
  const date = new Date(utc);
  if (!Number.isFinite(date.getTime())) return bucket;
  const wd = ENTRY_DATE_SHORT_WEEKDAYS[date.getUTCDay()];
  const mon = ENTRY_DATE_SHORT_MONTHS[mo - 1];
  if (!wd || !mon) return bucket;
  return `${wd}, ${mon} ${d}, ${y}`;
}

/** Green if positive, red if negative; default text color at zero. */
function pnlColorStyle(n: number) {
  if (n > 0) return styles.positive;
  if (n < 0) return styles.negative;
  return undefined;
}

function MetricRow({
  label,
  value,
  compact,
}: {
  label: string;
  value: string | number;
  compact?: boolean;
}) {
  return (
    <View style={[styles.metricRow, compact && styles.metricRowCompact]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function MetricPnlRow({
  label,
  amount,
  compact,
}: {
  label: string;
  amount: number;
  compact?: boolean;
}) {
  return (
    <View style={[styles.metricRow, compact && styles.metricRowCompact]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, pnlColorStyle(amount)]}>
        {fmtMoney(amount)}
      </Text>
    </View>
  );
}

type SettledSummary = NonNullable<CliPrintModel["settled"]>;

function SettledSection({
  s,
  onRefreshDataset,
  refreshDatasetLoading,
  isPartialDataset,
  fullHistoryStale,
  datasetRefreshError,
}: {
  s: SettledSummary | null;
  onRefreshDataset?: () => void;
  refreshDatasetLoading?: boolean;
  isPartialDataset?: boolean;
  fullHistoryStale?: boolean;
  datasetRefreshError?: string | null;
}) {
  return (
    <View style={styles.settledCard}>
      <View style={styles.settledHeaderRow}>
        <Text style={styles.settledSectionTitle}>SETTLED</Text>
        {onRefreshDataset ? (
          <ActionButton
            label={isPartialDataset ? "Load full history" : "Refresh"}
            onPress={onRefreshDataset}
            loading={refreshDatasetLoading ?? false}
            style={styles.analyticsHeaderActionBtn}
          />
        ) : null}
      </View>
      {isPartialDataset || fullHistoryStale ? (
        <Text style={styles.meta}>
          {isPartialDataset
            ? "Stats use last 200 trades until you load full history."
            : "Full history may be stale — refresh to update."}
        </Text>
      ) : null}
      {datasetRefreshError ? (
        <Text style={styles.settledError}>{datasetRefreshError}</Text>
      ) : null}
      {s ? (
        <>
          <View style={styles.settledHero}>
            <Text style={styles.settledHeroLabel}>Total P&amp;L</Text>
            <Text style={[styles.settledHeroAmount, pnlColorStyle(s.totalPnl)]}>
              {fmtMoney(s.totalPnl)}
            </Text>
          </View>
          <View style={styles.settledKpiRow}>
            <View style={styles.settledKpi}>
              <Text style={styles.settledKpiLabel}>Win rate</Text>
              <Text style={styles.settledKpiValue}>{fmtPct(s.winRate)}</Text>
            </View>
            <View style={styles.settledKpi}>
              <Text style={styles.settledKpiLabel}>Settled</Text>
              <Text style={styles.settledKpiValue}>{s.count}</Text>
            </View>
            <View style={styles.settledKpi}>
              <Text style={styles.settledKpiLabel}>W / L / flat</Text>
              <Text style={styles.settledKpiValue} numberOfLines={1}>
                {s.wins} · {s.losses} · {s.flat}
              </Text>
            </View>
          </View>
          <View style={styles.settledDivider} />
          <Text style={styles.settledGroupLabel}>Averages</Text>
          <MetricPnlRow label="Avg P&amp;L" amount={s.avgPnl} compact />
          <MetricPnlRow label="Avg win" amount={s.avgWin} compact />
          <MetricPnlRow label="Avg loss" amount={s.avgLoss} compact />
          <View style={styles.settledDivider} />
          <Text style={styles.settledGroupLabel}>Costs &amp; edge</Text>
          <MetricRow
            label="Total fees"
            value={fmtCurrency(s.totalFees)}
            compact
          />
          <MetricRow
            label="Total cost"
            value={fmtCurrency(s.totalCost)}
            compact
          />
          <MetricPnlRow
            label="P&L if all won"
            amount={s.totalMaxWinPnl}
            compact
          />
          <MetricRow
            label="Fee / cost"
            value={fmtPct(s.feeToCostRatio)}
            compact
          />
          <MetricRow
            label="Avg edge %"
            value={`${s.avgEdgePct.toFixed(1)}%`}
            compact
          />
          {s.avgEdgeWinners != null || s.avgEdgeLosers != null ? (
            <>
              <View style={styles.settledDivider} />
              <Text style={styles.settledGroupLabel}>Edge by outcome</Text>
              {s.avgEdgeWinners != null ? (
                <MetricRow
                  label="Avg edge (winners)"
                  value={`${s.avgEdgeWinners.toFixed(1)}%`}
                  compact
                />
              ) : null}
              {s.avgEdgeLosers != null ? (
                <MetricRow
                  label="Avg edge (losers)"
                  value={`${s.avgEdgeLosers.toFixed(1)}%`}
                  compact
                />
              ) : null}
            </>
          ) : null}
        </>
      ) : (
        <Text style={styles.muted}>No settled trades in dataset.</Text>
      )}
    </View>
  );
}

/** Report order = CLI / table order; metrics = resort by column. */
type ReportOrderSort = "report" | "trades" | "pnl" | "winRate";

function sortedBucketRows(
  rows: BucketRow[],
  sort: ReportOrderSort,
): BucketRow[] {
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
}

function HourOfDayBucketTable({ rows }: { rows: BucketRow[] }) {
  const withoutUnknown = useMemo(
    () =>
      rows.filter((r) => {
        const b = r.bucket.trim().toLowerCase();
        return b !== "unknown" && b !== "unkown";
      }),
    [rows],
  );
  return (
    <RankableBucketTable
      title="By entry hour of day"
      rows={withoutUnknown}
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

const ASSET_PREFIX_SORT_OPTIONS: {
  key: EntryDateSort;
  label: string;
}[] = [
  { key: "date", label: "Prefix" },
  { key: "trades", label: "Trades" },
  { key: "pnl", label: "P&L" },
  { key: "winRate", label: "Win %" },
];

function assetPrefixStatsToBucketRows(
  rows: CliPrintModel["byAssetPrefix"],
): BucketRow[] {
  return rows.map((a) => ({
    bucket: a.prefix,
    count: a.count,
    wins: Math.round(a.winRate * a.count),
    winRate: a.winRate,
    totalPnl: a.totalPnl,
    avgPnl: a.count > 0 ? a.totalPnl / a.count : 0,
    avgEdgePct: 0,
  }));
}

function sortedEntryDateRows(
  rows: BucketRow[],
  sort: EntryDateSort,
): BucketRow[] {
  if (sort === "date") {
    return [...rows].sort((a, b) => a.bucket.localeCompare(b.bucket));
  }
  return sortedBucketRows(rows, sort);
}

/** Entry date bucket table with “Rank by” controls. */
function EntryDateBucketTable({ rows }: { rows: BucketRow[] }) {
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
  const i = (DAY_OF_WEEK_ORDER_ET as readonly string[]).indexOf(bucket);
  return i >= 0 ? i : 999;
}

function sortedDayOfWeekRows(
  rows: BucketRow[],
  sort: DayOfWeekSort,
): BucketRow[] {
  if (sort === "day") {
    return [...rows].sort(
      (a, b) => dayOfWeekOrderIndex(a.bucket) - dayOfWeekOrderIndex(b.bucket),
    );
  }
  return sortedBucketRows(rows, sort);
}

/** Entry day of week bucket table with “Rank by” controls. */
function DayOfWeekBucketTable({ rows }: { rows: BucketRow[] }) {
  const [sort, setSort] = useState<DayOfWeekSort>("day");
  const withoutUnknown = useMemo(
    () =>
      rows.filter((r) => {
        const b = r.bucket.trim().toLowerCase();
        return b !== "unknown" && b !== "unkown";
      }),
    [rows],
  );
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
}

type AssetPrefixWindow = "allTime" | "last14";

function AssetPrefixSection({ model }: { model: CliPrintModel }) {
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
          Window ≥ {meta.entryCreatedAtGte} · as of {meta.asOf} ·{" "}
          {meta.settledTradesInWindow} settled in window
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
}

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
            style={[styles.rankChip, mode === "best" && styles.rankChipActive]}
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
            style={[styles.rankChip, mode === "worst" && styles.rankChipActive]}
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
              <Text style={[styles.td, styles.tdBucket]} numberOfLines={1}>
                {h.ticker}
              </Text>
              <Text style={styles.td}>1</Text>
              <Text style={styles.td}>—</Text>
              <Text
                style={[styles.td, styles.tableCellPnl, pnlColorStyle(h.pnl)]}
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
}

/** Grouped block inside AI model metrics for clearer scan and spacing. */
function AiSubSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.aiSubSection}>
      <Text style={styles.aiSubSectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function AiModelSection({
  trades,
  aiModelStatus,
  aiModelConfidenceThreshold,
  aiModelConfidenceLowerBound,
  aiModelConfidenceUpperBound,
  onRefreshTrades,
}: {
  trades: TradeRecord[];
  aiModelStatus: AiModelStatus | null;
  aiModelConfidenceThreshold?: number;
  aiModelConfidenceLowerBound?: number;
  aiModelConfidenceUpperBound?: number;
  /** Refetch trades after clearing AI fields (e.g. load full history). */
  onRefreshTrades?: () => void;
}) {
  const [sendCommand, { isLoading: resettingTradeAi }] = useSendCommandMutation();

  const activeThreshold =
    aiModelConfidenceThreshold ?? DEFAULT_AI_DECISION_THRESHOLD;
  const activeLowerBound =
    aiModelConfidenceLowerBound ?? DEFAULT_AI_LOWER_BOUND;
  const activeUpperBound =
    aiModelConfidenceUpperBound ?? DEFAULT_AI_UPPER_BOUND;
  const settledWithPred = useMemo(() => toAiScoredTrades(trades), [trades]);
  const settledWithinDecisionBounds = useMemo(
    () =>
      settledWithPred.filter(
        (t) => t.prob >= activeLowerBound && t.prob <= activeUpperBound,
      ),
    [settledWithPred, activeLowerBound, activeUpperBound],
  );

  const confusion = useMemo(
    () => computeConfusion(settledWithinDecisionBounds, activeThreshold),
    [settledWithinDecisionBounds, activeThreshold],
  );
  const confusionPnl = useMemo(
    () => computeConfusionPnl(settledWithinDecisionBounds, activeThreshold),
    [settledWithinDecisionBounds, activeThreshold],
  );
  const brier = useMemo(
    () => brierScore(settledWithinDecisionBounds),
    [settledWithinDecisionBounds],
  );
  const prLoss = useMemo(
    () => prAucLoss(settledWithinDecisionBounds),
    [settledWithinDecisionBounds],
  );
  const thresholdRows: ThresholdSweepRow[] = useMemo(() => {
    return thresholdSweep(
      settledWithinDecisionBounds,
      confidenceThresholdSweepGrid(activeLowerBound),
    );
  }, [settledWithinDecisionBounds]);
  const settledWithPredTrades = useMemo(
    () =>
      trades.filter(
        (t) =>
          t.status === "settled" && t.pnl !== null && t.aiPredWinProb != null,
      ),
    [trades],
  );

  const bucketRows = useMemo(() => {
    const buckets = [
      { min: 0.5, max: 0.6, label: "0.50-0.59" },
      { min: 0.6, max: 0.7, label: "0.60-0.69" },
      { min: 0.7, max: 0.8, label: "0.70-0.79" },
      { min: 0.8, max: 0.9, label: "0.80-0.89" },
      { min: 0.9, max: 1.01, label: "0.90-1.00" },
    ];
    return buckets
      .map((b) => {
        const rows = settledWithPredTrades.filter((t) => {
          const p = t.aiPredWinProb ?? 0;
          return p >= b.min && p < b.max;
        });
        const wins = rows.filter((t) => (t.pnl ?? 0) > 0).length;
        const avgPred =
          rows.length > 0
            ? rows.reduce((s, t) => s + (t.aiPredWinProb ?? 0), 0) / rows.length
            : 0;
        return {
          bucket: b.label,
          count: rows.length,
          winRate: rows.length > 0 ? wins / rows.length : 0,
          avgPred,
          trustPnl: trustSuggestionPnl(
            rows,
            activeLowerBound,
            activeUpperBound,
            activeThreshold,
          ),
        };
      })
      .filter((r) => r.count > 0);
  }, [
    settledWithPredTrades,
    activeLowerBound,
    activeUpperBound,
    activeThreshold,
  ]);

  const handleResetTradeAiFields = () => {
    const msg =
      "Remove AI prediction fields from every trade in Firestore? Use this after changing models so analytics are not mixed with old predictions.";
    const run = () => {
      void (async () => {
        try {
          const result = await sendCommand({
            command: "reset_trade_ai_fields",
          }).unwrap();
          onRefreshTrades?.();
          const detail =
            typeof result.tradeCount === "number"
              ? `${result.message} (${result.tradeCount} documents)`
              : result.message;
          if (Platform.OS === "web") {
            if (typeof window !== "undefined") window.alert(detail);
          } else {
            RNAlert.alert("AI fields cleared", detail);
          }
        } catch (err) {
          const text =
            err && typeof err === "object" && "message" in err
              ? String((err as { message: string }).message)
              : String(err);
          if (Platform.OS === "web") {
            if (typeof window !== "undefined") window.alert(text);
          } else {
            RNAlert.alert("Reset failed", text);
          }
        }
      })();
    };
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(msg)) run();
      return;
    }
    RNAlert.alert("Reset trade AI fields", msg, [
      { text: "Cancel", style: "cancel" },
      { text: "Reset", style: "destructive", onPress: run },
    ]);
  };

  return (
    <CollapsibleSection
      title="AI model metrics"
      headerRight={
        <ActionButton
          label="Reset"
          onPress={handleResetTradeAiFields}
          loading={resettingTradeAi}
          style={styles.analyticsHeaderActionBtn}
        />
      }
    >
      <AiSubSection title="Training (validation)">
        {aiModelStatus?.latest ? (
          <>
            <Text style={styles.aiSubMeta}>
              Last trained {fmtDateTime(aiModelStatus.latest.trainedAt)}
            </Text>
            <View style={styles.aiMetricStack}>
              <MetricRow
                label="Validation accuracy"
                value={fmtPct(aiModelStatus.latest.valAccuracy)}
              />
              <MetricRow
                label="Validation AUC"
                value={aiModelStatus.latest.valAuc.toFixed(3)}
              />
              <MetricRow
                label="Validation loss"
                value={aiModelStatus.latest.valLoss.toFixed(4)}
              />
              {typeof aiModelStatus.latest.valPrAucLoss === "number" ? (
                <MetricRow
                  label="Validation PR-AUC (loss)"
                  value={aiModelStatus.latest.valPrAucLoss.toFixed(3)}
                />
              ) : null}
              {typeof aiModelStatus.latest.valSpecificity === "number" ? (
                <MetricRow
                  label="Validation specificity"
                  value={fmtPct(aiModelStatus.latest.valSpecificity)}
                />
              ) : null}
              {(() => {
                const fpFnWeightedLoss =
                  aiModelStatus.latest.valFpFnWeightedLoss ??
                  aiModelStatus.latest.valFnPnlWeightedLoss ??
                  aiModelStatus.latest.valFnPnlWeightedCost;
                return typeof fpFnWeightedLoss === "number" ? (
                  <MetricPnlRow
                    label="Validation FP/FN weighted loss"
                    amount={-Math.abs(fpFnWeightedLoss)}
                  />
                ) : null;
              })()}
              {typeof (aiModelStatus.latest.valTpTnAmount ?? aiModelStatus.latest.valTpPnlAmount) === "number" ? (
                <MetricPnlRow
                  label="Validation TP/TN amount"
                  amount={aiModelStatus.latest.valTpTnAmount ?? aiModelStatus.latest.valTpPnlAmount ?? 0}
                />
              ) : null}
              {typeof aiModelStatus.latest.valTrustPnl === "number" ? (
                <MetricPnlRow
                  label="Validation trust P&L"
                  amount={aiModelStatus.latest.valTrustPnl}
                />
              ) : null}
              <MetricRow
                label="Train / val samples"
                value={`${aiModelStatus.latest.trainSamples} / ${aiModelStatus.latest.valSamples}`}
              />
            </View>
            {typeof aiModelStatus.latest.recommendedValThreshold === "number" ? (
              <Text style={styles.aiSubMeta}>
                Last run val sweep (in-bounds): best threshold by Trust P&L{" "}
                {fmtPct(aiModelStatus.latest.recommendedValThreshold)}
                {typeof aiModelStatus.latest.recommendedValTrustPnl ===
                "number"
                  ? ` (${fmtMoney(aiModelStatus.latest.recommendedValTrustPnl)} on val)`
                  : ""}
                {typeof aiModelStatus.latest.valInBoundsSweepSamples ===
                "number"
                  ? ` · ${aiModelStatus.latest.valInBoundsSweepSamples} val rows in band`
                  : ""}
                {Math.abs(
                  aiModelStatus.latest.recommendedValThreshold -
                    activeThreshold,
                ) > 0.005
                  ? ` — live gate uses ${fmtPct(activeThreshold)}; consider aligning if you want training and prod to match.`
                  : ""}
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={styles.muted}>No completed AI training run yet.</Text>
        )}
      </AiSubSection>

      <AiSubSection title="Live gate">
        <Text style={styles.aiSubHint}>
          Same probability band and decision threshold as the running bot.
          Later blocks use settled trades whose prediction falls inside this
          band (in-bounds).
        </Text>
        <View style={styles.aiMetricStack}>
          <MetricRow
            label="Lower / upper bounds"
            value={`${fmtPct(activeLowerBound)} / ${fmtPct(activeUpperBound)}`}
            compact
          />
          <MetricRow
            label="Decision threshold"
            value={fmtPct(activeThreshold)}
            compact
          />
          <MetricRow
            label="In-bounds samples"
            value={`${confusion.total} / ${settledWithPred.length}`}
            compact
          />
        </View>
      </AiSubSection>

      <AiSubSection title="Confusion matrix">
        <View style={[styles.confusionTable, styles.aiConfusionTable]}>
          <View style={styles.confusionHeaderRow}>
            <Text style={[styles.confusionCell, styles.confusionCornerCell]}> </Text>
            <Text style={[styles.confusionCell, styles.confusionHeaderCell]}>
              Actual win
            </Text>
            <Text style={[styles.confusionCell, styles.confusionHeaderCell]}>
              Actual loss
            </Text>
          </View>
          <View style={styles.confusionRow}>
            <Text style={[styles.confusionCell, styles.confusionHeaderCell]}>
              Pred win
            </Text>
            <Text style={styles.confusionCell}>{confusion.tp}</Text>
            <Text style={styles.confusionCell}>{confusion.fp}</Text>
          </View>
          <View style={styles.confusionRow}>
            <Text style={[styles.confusionCell, styles.confusionHeaderCell]}>
              Pred loss
            </Text>
            <Text style={styles.confusionCell}>{confusion.fn}</Text>
            <Text style={styles.confusionCell}>{confusion.tn}</Text>
          </View>
        </View>
        <View style={[styles.aiMetricStack, styles.aiStackBelowTable]}>
          <MetricRow label="Samples (matrix)" value={confusion.total} compact />
          <MetricRow
            label="Precision / recall"
            value={`${fmtPct(confusion.precision)} / ${fmtPct(confusion.recall)}`}
            compact
          />
          <MetricRow
            label="Specificity"
            value={fmtPct(confusion.specificity)}
            compact
          />
          <MetricRow
            label="Balanced accuracy"
            value={fmtPct(confusion.balancedAccuracy)}
            compact
          />
        </View>
      </AiSubSection>

      <AiSubSection title="Calibration (in-bounds)">
        <View style={styles.aiMetricStack}>
          <MetricRow label="PR-AUC (loss)" value={prLoss.toFixed(3)} compact />
          <MetricRow label="Brier score" value={brier.toFixed(4)} compact />
        </View>
      </AiSubSection>

      <AiSubSection title="Confusion P&amp;L (in-bounds)">
        <View style={styles.aiMetricStack}>
          <MetricPnlRow
            label="TP total / avg"
            amount={confusionPnl.tpPnl}
            compact
          />
          <MetricPnlRow
            label="FP total / avg"
            amount={confusionPnl.fpPnl}
            compact
          />
          <MetricPnlRow
            label="FN total / avg"
            amount={confusionPnl.fnPnl}
            compact
          />
          <MetricPnlRow
            label="TN total / avg"
            amount={confusionPnl.tnPnl}
            compact
          />
          <MetricRow
            label="TP avg / FP avg"
            value={`${fmtMoney(confusionPnl.tpAvgPnl)} / ${fmtMoney(confusionPnl.fpAvgPnl)}`}
            compact
          />
          <MetricRow
            label="FN avg / TN avg"
            value={`${fmtMoney(confusionPnl.fnAvgPnl)} / ${fmtMoney(confusionPnl.tnAvgPnl)}`}
            compact
          />
        </View>
      </AiSubSection>

      <AiSubSection title="Threshold sweep (in-bounds)">
        {thresholdRows.length === 0 ? (
          <Text style={styles.muted}>
            No in-bounds settled trades with AI predictions available.
          </Text>
        ) : (
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator
            style={styles.aiHScroll}
          >
            <View style={styles.aiWideTable}>
              <View style={[styles.tableHeader, styles.aiTableHeader]}>
                <Text style={[styles.th, styles.thBucket]}>Thresh</Text>
                <Text style={styles.th}>N</Text>
                <Text style={styles.th}>Take</Text>
                <Text style={styles.th}>Prec</Text>
                <Text style={styles.th}>Rec</Text>
                <Text style={styles.th}>Spec</Text>
                <Text style={styles.th}>Bal</Text>
                <Text style={[styles.th, styles.thTrustPnl]}>Trust P&amp;L</Text>
              </View>
              {thresholdRows.map((row) => (
                <View key={row.threshold} style={styles.tableRow}>
                  <Text style={[styles.td, styles.tdBucket]}>
                    {row.threshold.toFixed(2)}
                  </Text>
                  <Text style={styles.td}>{row.samples}</Text>
                  <Text style={styles.td}>{row.accepted}</Text>
                  <Text style={styles.td}>{fmtPct(row.precision)}</Text>
                  <Text style={styles.td}>{fmtPct(row.recall)}</Text>
                  <Text style={styles.td}>{fmtPct(row.specificity)}</Text>
                  <Text style={styles.td}>{fmtPct(row.balancedAccuracy)}</Text>
                  <Text
                    style={[
                      styles.td,
                      styles.tdTrustPnl,
                      styles.tableCellPnl,
                      pnlColorStyle(row.trustPnl),
                    ]}
                  >
                    {fmtMoney(row.trustPnl)}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </AiSubSection>

      <AiSubSection title="Win rate by confidence">
        <Text style={styles.aiTrustHint}>
          Trust P&amp;L: realized P&amp;L if you only kept trades the model called a
          win (predicted loss → skipped, $0).
        </Text>
        {bucketRows.length === 0 ? (
          <Text style={styles.muted}>
            No settled trades with recorded AI predictions yet.
          </Text>
        ) : (
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator
            style={styles.aiHScroll}
          >
            <View style={styles.aiBucketTable}>
              <View style={[styles.tableHeader, styles.aiTableHeader]}>
                <Text style={[styles.th, styles.thBucket]}>Bucket</Text>
                <Text style={styles.th}>N</Text>
                <Text style={styles.th}>Pred %</Text>
                <Text style={styles.th}>Win %</Text>
                <Text style={[styles.th, styles.thTrustPnl]}>Trust P&amp;L</Text>
              </View>
              {bucketRows.map((r) => (
                <View key={r.bucket} style={styles.tableRow}>
                  <Text style={[styles.td, styles.tdBucket]}>{r.bucket}</Text>
                  <Text style={styles.td}>{r.count}</Text>
                  <Text style={styles.td}>{fmtPct(r.avgPred)}</Text>
                  <Text style={styles.td}>{fmtPct(r.winRate)}</Text>
                  <Text
                    style={[
                      styles.td,
                      styles.tdTrustPnl,
                      styles.tableCellPnl,
                      pnlColorStyle(r.trustPnl),
                    ]}
                  >
                    {fmtMoney(r.trustPnl)}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </AiSubSection>
    </CollapsibleSection>
  );
}

function tradeLegLabel(t: TradeRecord): "YES" | "NO" | "BOTH" {
  const hasYes = (t.yesContracts ?? 0) > 0;
  const hasNo = (t.noContracts ?? 0) > 0;
  if (hasYes && hasNo) return "BOTH";
  return hasYes ? "YES" : "NO";
}

function AiDrivenTradesSection({ trades }: { trades: TradeRecord[] }) {
  const aiDriven = useMemo(
    () =>
      trades
        .filter((t) => t.aiDecisionUsed === true)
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
}

export default function AnalyticsModelView({
  model,
  trades,
  aiModelStatus,
  aiModelConfidenceThreshold,
  aiModelConfidenceLowerBound,
  aiModelConfidenceUpperBound,
  onRefreshDataset,
  refreshDatasetLoading,
  isPartialDataset,
  fullHistoryStale,
  datasetRefreshError,
}: {
  model: CliPrintModel;
  trades: TradeRecord[];
  aiModelStatus: AiModelStatus | null;
  aiModelConfidenceThreshold?: number;
  aiModelConfidenceLowerBound?: number;
  aiModelConfidenceUpperBound?: number;
  onRefreshDataset?: () => void;
  refreshDatasetLoading?: boolean;
  isPartialDataset?: boolean;
  fullHistoryStale?: boolean;
  datasetRefreshError?: string | null;
}) {
  const s = model.settled;

  return (
    <View>
      <SettledSection
        s={s ?? null}
        onRefreshDataset={onRefreshDataset}
        refreshDatasetLoading={refreshDatasetLoading}
        isPartialDataset={isPartialDataset}
        fullHistoryStale={fullHistoryStale}
        datasetRefreshError={datasetRefreshError}
      />

      <AiModelSection
        trades={trades}
        aiModelStatus={aiModelStatus}
        aiModelConfidenceThreshold={aiModelConfidenceThreshold}
        aiModelConfidenceLowerBound={aiModelConfidenceLowerBound}
        aiModelConfidenceUpperBound={aiModelConfidenceUpperBound}
        onRefreshTrades={onRefreshDataset}
      />
      <AiLossAnalysisSection
        trades={trades}
        aiModelConfidenceThreshold={aiModelConfidenceThreshold}
        aiModelConfidenceLowerBound={aiModelConfidenceLowerBound}
        aiModelConfidenceUpperBound={aiModelConfidenceUpperBound}
        isPartialDataset={isPartialDataset}
      />
      <AiDrivenTradesSection trades={trades} />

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
        rows={model.buckets.byTimeToCloseAtEntry.filter((r) => {
          const b = r.bucket.trim().toLowerCase();
          return (
            b !== "unknown" &&
            b !== "unkown" &&
            r.bucket !== "15–30m" &&
            r.bucket !== "30–60m" &&
            r.bucket !== "60m+"
          );
        })}
      />
      <RankableBucketTable
        title="By entry hour bucket"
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
  settledCard: {
    backgroundColor: theme.panel,
    padding: 12,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.border,
    marginBottom: 12,
  },
  settledHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
  },
  settledSectionTitle: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1,
    flex: 1,
    minWidth: 0,
  },
  /** Same compact `ActionButton` treatment for settled Refresh and AI Reset (tighter horizontal pad). */
  analyticsHeaderActionBtn: {
    flexShrink: 0,
    alignSelf: "center",
    paddingHorizontal: 6,
  },
  settledError: {
    color: theme.errorSoft,
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 8,
  },
  aiSubSection: {
    backgroundColor: theme.cardSubtle,
    borderRadius: theme.radiusCard,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 12,
    marginBottom: 10,
  },
  aiSubSectionTitle: {
    color: theme.accent,
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.2,
    marginBottom: 10,
  },
  aiSubMeta: {
    color: theme.textMuted,
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 10,
    lineHeight: 16,
  },
  aiSubHint: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
    lineHeight: 14,
    marginBottom: 10,
  },
  aiMetricStack: {
    gap: 6,
  },
  aiStackBelowTable: {
    marginTop: 10,
  },
  aiConfusionTable: {
    marginBottom: 0,
  },
  aiHScroll: {
    marginTop: 2,
  },
  aiWideTable: {
    minWidth: 520,
    paddingBottom: 4,
  },
  aiBucketTable: {
    minWidth: 300,
    paddingBottom: 4,
  },
  aiTableHeader: {
    paddingVertical: 8,
  },
  meta: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
    marginBottom: 8,
  },
  muted: {
    color: theme.textSubtle,
    fontSize: 12,
    fontFamily: "monospace",
  },
  metricRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 4,
  },
  metricRowCompact: {
    marginBottom: 2,
  },
  metricLabel: {
    color: theme.textMuted,
    fontSize: 11,
    fontFamily: "monospace",
    flex: 1,
  },
  metricValue: {
    color: theme.textPrimary,
    fontSize: 11,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  tableHeader: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    borderBottomWidth: 1,
    borderBottomColor: theme.borderStrong,
    paddingVertical: 6,
    gap: 6,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    paddingVertical: 5,
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  th: {
    color: theme.textSubtle,
    fontSize: 9,
    fontWeight: "600",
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
    color: theme.textMuted,
    fontSize: 9,
    fontFamily: "monospace",
    width: 56,
    textAlign: "right",
  },
  tdBucket: {
    flex: 1,
    width: undefined,
    textAlign: "left",
    color: theme.textSecondary,
  },
  tableCellPnl: {
    fontWeight: "600",
  },
  negative: {
    color: theme.error,
  },
  positive: {
    color: theme.success,
  },
  rankByRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 10,
  },
  rankByLabel: {
    color: theme.textSubtle,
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
    borderColor: theme.borderStrong,
    backgroundColor: theme.card,
  },
  rankChipActive: {
    borderColor: theme.accent,
    backgroundColor: theme.accentMutedBgAlt,
  },
  rankChipText: {
    color: theme.textMuted,
    fontSize: 10,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  rankChipTextActive: {
    color: theme.textIndigo200,
  },
  settledHero: {
    marginBottom: 6,
  },
  settledHeroLabel: {
    color: theme.textMuted,
    fontSize: 10,
    fontFamily: "monospace",
    fontWeight: "600",
    marginBottom: 2,
    letterSpacing: 0.6,
  },
  settledHeroAmount: {
    fontSize: 18,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: -0.3,
  },
  settledKpiRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 0,
  },
  settledKpi: {
    flex: 1,
    minWidth: 0,
    backgroundColor: theme.card,
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: theme.radiusCard,
    borderWidth: 1,
    borderColor: theme.border,
  },
  settledKpiLabel: {
    color: theme.textSubtle,
    fontSize: 8,
    fontFamily: "monospace",
    marginBottom: 2,
    fontWeight: "600",
  },
  settledKpiValue: {
    color: theme.textPrimary,
    fontSize: 11,
    fontFamily: "monospace",
    fontWeight: "700",
  },
  settledDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: theme.borderStrong,
    marginVertical: 8,
  },
  settledGroupLabel: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
    fontWeight: "700",
    letterSpacing: 0.8,
    marginBottom: 4,
    marginTop: 0,
  },
  aiTrustHint: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
    marginBottom: 10,
    lineHeight: 14,
  },
  thTrustPnl: {
    width: 72,
  },
  tdTrustPnl: {
    width: 72,
  },
  confusionTable: {
    borderWidth: 1,
    borderColor: theme.borderStrong,
    borderRadius: theme.radiusCard,
    overflow: "hidden",
    marginBottom: 8,
  },
  confusionHeaderRow: {
    flexDirection: "row",
    backgroundColor: theme.card,
  },
  confusionRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: theme.borderStrong,
  },
  confusionCell: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    color: theme.textPrimary,
    fontSize: 10,
    fontFamily: "monospace",
    textAlign: "center",
    borderLeftWidth: 1,
    borderLeftColor: theme.borderStrong,
  },
  confusionCornerCell: {
    borderLeftWidth: 0,
  },
  confusionHeaderCell: {
    color: theme.textMuted,
    fontWeight: "700",
  },
});

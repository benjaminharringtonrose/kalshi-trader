import React, { useMemo } from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import type { TradeRecord } from "../../utils/types";
import {
  analyzeAiLosses,
  assetLabelFromTicker,
} from "../../utils/aiLossAnalysis";
import { theme } from "../../utils/theme";

const DEFAULT_LOWER = 0.45;
const DEFAULT_UPPER = 0.95;
const DEFAULT_THRESHOLD = 0.68;

function fmtMoney(n: number) {
  const sign = n >= 0 ? "+" : "";
  return `${sign}$${Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtPct(n: number) {
  return `${(n * 100).toFixed(1)}%`;
}

function fmtPctPoints(n: number | undefined) {
  if (n === undefined || !Number.isFinite(n)) return "—";
  return `${n.toFixed(1)}`;
}

function fmtShortDate(iso: string | null | undefined) {
  if (!iso?.trim()) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso.slice(0, 10);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  let h24 = d.getHours();
  const min = d.getMinutes();
  const am = h24 < 12 ? "AM" : "PM";
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  return `${month}/${day} ${h12}:${min.toString().padStart(2, "0")}${am}`;
}

function primarySide(t: TradeRecord): "YES" | "NO" {
  return (t.yesContracts ?? 0) >= (t.noContracts ?? 0) ? "YES" : "NO";
}

function MetricRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metricRow}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function MetricPnlRow({ label, amount }: { label: string; amount: number }) {
  return (
    <View style={styles.metricRow}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text
        style={[
          styles.metricValue,
          amount > 0 ? styles.positive : amount < 0 ? styles.negative : null,
        ]}
      >
        {fmtMoney(amount)}
      </Text>
    </View>
  );
}

function FalsePositiveTable({ rows }: { rows: TradeRecord[] }) {
  if (rows.length === 0) {
    return (
      <Text style={styles.muted}>
        No false positives in-band at the current threshold (pred win → actual
        loss).
      </Text>
    );
  }
  return (
    <ScrollView
      horizontal
      nestedScrollEnabled
      showsHorizontalScrollIndicator
      style={styles.hScroll}
    >
      <View style={styles.table}>
        <View style={styles.headerRow}>
          <Text style={[styles.th, styles.colSettled]}>Settled</Text>
          <Text style={[styles.th, styles.colAsset]}>Asset</Text>
          <Text style={[styles.th, styles.colNarrow]}>Side</Text>
          <Text style={[styles.th, styles.colPnl]}>P&amp;L</Text>
          <Text style={[styles.th, styles.colAi]}>AI p</Text>
          <Text style={[styles.th, styles.colEdge]}>Edge</Text>
          <Text style={[styles.th, styles.colStrike]}>Spot−str</Text>
          <Text style={[styles.th, styles.colSpread]}>Dir spr</Text>
          <Text style={[styles.th, styles.colWhy]}>Strategy / reason</Text>
        </View>
        {rows.map((t) => (
          <View key={t.id} style={styles.dataRow}>
            <Text style={[styles.td, styles.colSettled]}>
              {fmtShortDate(t.settledAt)}
            </Text>
            <Text style={[styles.td, styles.colAsset]}>
              {assetLabelFromTicker(t.ticker)}
            </Text>
            <Text style={[styles.td, styles.colNarrow]}>{primarySide(t)}</Text>
            <Text style={[styles.td, styles.colPnl, styles.negative]}>
              {fmtMoney(t.pnl ?? 0)}
            </Text>
            <Text style={[styles.td, styles.colAi]}>
              {fmtPct(t.aiPredWinProb ?? 0)}
            </Text>
            <Text style={[styles.td, styles.colEdge]}>
              {fmtPctPoints(t.edgePct)}pp
            </Text>
            <Text style={[styles.td, styles.colStrike]}>
              {t.entrySpotVsStrikePct != null
                ? `${t.entrySpotVsStrikePct.toFixed(1)}`
                : "—"}
            </Text>
            <Text style={[styles.td, styles.colSpread]}>
              {t.directionalSpreadAtEntry != null
                ? t.directionalSpreadAtEntry.toFixed(3)
                : "—"}
            </Text>
            <Text style={[styles.td, styles.colWhy]} numberOfLines={2}>
              {[t.strategy, t.entryReason].filter(Boolean).join(" · ") || "—"}
            </Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export default function AiLossAnalysisSection({
  trades,
  aiModelConfidenceThreshold,
  aiModelConfidenceLowerBound,
  aiModelConfidenceUpperBound,
  isPartialDataset,
}: {
  trades: TradeRecord[];
  aiModelConfidenceThreshold?: number;
  aiModelConfidenceLowerBound?: number;
  aiModelConfidenceUpperBound?: number;
  isPartialDataset?: boolean;
}) {
  const lower = aiModelConfidenceLowerBound ?? DEFAULT_LOWER;
  const upper = aiModelConfidenceUpperBound ?? DEFAULT_UPPER;
  const threshold = aiModelConfidenceThreshold ?? DEFAULT_THRESHOLD;

  const analysis = useMemo(
    () =>
      analyzeAiLosses({
        trades,
        lowerBound: lower,
        upperBound: upper,
        threshold,
      }),
    [trades, lower, upper, threshold],
  );

  const { summary, probBuckets, byAsset, falsePositives } = analysis;
  const fpShare =
    summary.inBoundsLossCount > 0
      ? summary.falsePositiveCount / summary.inBoundsLossCount
      : 0;

  return (
    <CollapsibleSection
      title="AI model loss analysis"
      headerRight={
        isPartialDataset ? (
          <Text style={styles.partialHint}>partial</Text>
        ) : null
      }
    >
      <Text style={styles.hint}>
        Settled losses with AI predictions. False positive = in live gate band (
        {fmtPct(lower)}–{fmtPct(upper)}), predicted win at {fmtPct(threshold)},
        actual loss.
      </Text>

      <Text style={styles.blockTitle}>Overview</Text>
      <View style={styles.metricStack}>
        <MetricRow
          label="Total settled losses"
          value={`${summary.totalLossCount} (${fmtMoney(summary.totalLossPnl)})`}
        />
        <MetricRow
          label="Losses with AI score"
          value={`${summary.withAiPredCount} (${fmtMoney(summary.withAiPredPnl)})`}
        />
        <MetricPnlRow label="In-band losses" amount={summary.inBoundsLossPnl} />
        <MetricRow
          label="In-band false positives"
          value={`${summary.falsePositiveCount} (${fmtMoney(summary.falsePositivePnl)}) · ${fmtPct(fpShare)} of in-band losses`}
        />
        <MetricRow
          label="Avg AI p on losses / on FPs"
          value={`${fmtPct(summary.avgAiProbOnLosses)} / ${summary.falsePositiveCount > 0 ? fmtPct(summary.avgAiProbOnFalsePositives) : "—"}`}
        />
        <MetricRow
          label="Skipped wins (pred loss, in-band)"
          value={`${summary.skippedWinCount} (${fmtMoney(summary.skippedWinPnl)})`}
        />
        <MetricRow
          label="Out-of-band losses (no gate)"
          value={`${summary.outOfBoundsLossCount} (${fmtMoney(summary.outOfBoundsLossPnl)})`}
        />
      </View>

      {probBuckets.length > 0 ? (
        <>
          <Text style={styles.blockTitle}>Losses by AI probability</Text>
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator
            style={styles.hScroll}
          >
            <View style={styles.compactTable}>
              <View style={styles.headerRow}>
                <Text style={[styles.th, styles.colBucket]}>AI p</Text>
                <Text style={styles.th}>N</Text>
                <Text style={styles.th}>FP</Text>
                <Text style={[styles.th, styles.colPnlWide]}>Loss P&amp;L</Text>
                <Text style={styles.th}>Avg p</Text>
              </View>
              {probBuckets.map((r) => (
                <View key={r.label} style={styles.dataRow}>
                  <Text style={[styles.td, styles.colBucket]}>{r.label}</Text>
                  <Text style={styles.td}>{r.count}</Text>
                  <Text
                    style={[
                      styles.td,
                      r.falsePositiveCount > 0 && styles.fpHighlight,
                    ]}
                  >
                    {r.falsePositiveCount}
                  </Text>
                  <Text style={[styles.td, styles.colPnlWide, styles.negative]}>
                    {fmtMoney(r.totalPnl)}
                  </Text>
                  <Text style={styles.td}>{fmtPct(r.avgAiProb)}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
        </>
      ) : null}

      {byAsset.length > 0 ? (
        <>
          <Text style={styles.blockTitle}>Losses by asset</Text>
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator
            style={styles.hScroll}
          >
            <View style={styles.compactTable}>
              <View style={styles.headerRow}>
                <Text style={[styles.th, styles.colAsset]}>Asset</Text>
                <Text style={styles.th}>Losses</Text>
                <Text style={styles.th}>FP</Text>
                <Text style={[styles.th, styles.colPnlWide]}>Loss P&amp;L</Text>
                <Text style={styles.th}>Avg AI p</Text>
              </View>
              {byAsset.map((r) => (
                <View key={r.asset} style={styles.dataRow}>
                  <Text style={[styles.td, styles.colAsset]}>{r.asset}</Text>
                  <Text style={styles.td}>{r.lossCount}</Text>
                  <Text
                    style={[
                      styles.td,
                      r.falsePositiveCount > 0 && styles.fpHighlight,
                    ]}
                  >
                    {r.falsePositiveCount}
                  </Text>
                  <Text style={[styles.td, styles.colPnlWide, styles.negative]}>
                    {fmtMoney(r.totalPnl)}
                  </Text>
                  <Text style={styles.td}>{fmtPct(r.avgAiProbOnLosses)}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
        </>
      ) : null}

      <Text style={styles.blockTitle}>
        False positives (pred win → loss, worst first)
      </Text>
      <FalsePositiveTable rows={falsePositives} />
    </CollapsibleSection>
  );
}

const styles = StyleSheet.create({
  partialHint: {
    color: theme.warningBright,
    fontSize: 11,
    fontFamily: "monospace",
    marginRight: 4,
  },
  hint: {
    color: theme.textMuted,
    fontSize: 12,
    marginBottom: 12,
    lineHeight: 18,
  },
  blockTitle: {
    color: theme.textSecondary,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: "monospace",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginTop: 14,
    marginBottom: 8,
  },
  muted: {
    color: theme.textSubtle,
    fontSize: 13,
    lineHeight: 18,
  },
  metricStack: {
    gap: 4,
  },
  metricRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 4,
  },
  metricLabel: {
    color: theme.textMuted,
    fontSize: 12,
    fontFamily: "monospace",
    flex: 1,
    paddingRight: 8,
  },
  metricValue: {
    color: theme.textPrimary,
    fontSize: 12,
    fontFamily: "monospace",
    textAlign: "right",
  },
  positive: { color: theme.successEmphasisText },
  negative: { color: theme.errorSoft },
  fpHighlight: { color: theme.warningBright, fontWeight: "700" },
  hScroll: { marginHorizontal: -4 },
  table: {
    borderWidth: 1,
    borderColor: theme.borderStrong,
    borderRadius: theme.radiusCard,
    overflow: "hidden",
    minWidth: 720,
  },
  compactTable: {
    borderWidth: 1,
    borderColor: theme.borderStrong,
    borderRadius: theme.radiusCard,
    overflow: "hidden",
    minWidth: 360,
  },
  headerRow: {
    flexDirection: "row",
    backgroundColor: theme.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.borderStrong,
  },
  dataRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    backgroundColor: theme.cardInset,
  },
  th: {
    color: theme.textMuted,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
    paddingVertical: 8,
    paddingHorizontal: 8,
    textTransform: "uppercase",
    width: 56,
    textAlign: "center",
  },
  td: {
    color: theme.textPrimary,
    fontSize: 11,
    fontFamily: "monospace",
    paddingVertical: 8,
    paddingHorizontal: 8,
    width: 56,
    textAlign: "center",
    alignSelf: "center",
  },
  colSettled: { width: 96 },
  colAsset: { width: 52 },
  colNarrow: { width: 44 },
  colPnl: { width: 72 },
  colPnlWide: { width: 88 },
  colAi: { width: 52 },
  colEdge: { width: 56 },
  colStrike: { width: 56 },
  colSpread: { width: 56 },
  colBucket: { width: 72, textAlign: "left" },
  colWhy: { width: 180, textAlign: "left" },
});

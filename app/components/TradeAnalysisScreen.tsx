import React, { useMemo } from "react";
import { ScrollView, View, Text, StyleSheet } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import {
  buildCliPrintModel,
  fmtMoney,
  pct,
  rpadCell,
  type CliPrintModel,
  type BucketRow,
  type RankedEntryHourRow,
  type TradeRecord as CliTradeRecord,
} from "@kalshi/cli-trade-analysis";
import { firebaseConfig } from "../lib/firebase";

function MonoText({ children, style }: { children: React.ReactNode; style?: object }) {
  return (
    <Text style={[styles.mono, style]} selectable>
      {children}
    </Text>
  );
}

function bucketTable(title: string, rows: BucketRow[]) {
  const data = rows.filter((r) => r.count > 0);
  const W = 26;
  const lines: React.ReactNode[] = [
    <MonoText key={`${title}-h`}>{"\n--- " + title + " ---"}</MonoText>,
  ];
  if (data.length === 0) {
    lines.push(<MonoText key={`${title}-empty`}>{"  (no rows)"}</MonoText>);
    return lines;
  }
  lines.push(
    <MonoText key={`${title}-col`}>
      {`  ${rpadCell("Bucket", W)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"Total".padStart(10)}  ${"Avg".padStart(9)}  Edge`}
    </MonoText>,
  );
  lines.push(
    <MonoText key={`${title}-rule`}>{`  ${"-".repeat(92)}`}</MonoText>,
  );
  for (const r of data) {
    lines.push(
      <MonoText key={`${title}-${r.bucket}`}>
        {`  ${rpadCell(r.bucket, W)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}  ${fmtMoney(r.avgPnl).padStart(9)}  ${r.avgEdgePct.toFixed(1)}%`}
      </MonoText>,
    );
  }
  return lines;
}

function rankedTable(
  title: string,
  rows: RankedEntryHourRow[],
  bucketColumnLabel: string,
) {
  const lines: React.ReactNode[] = [
    <MonoText key={`${title}-h`}>{"\n--- " + title + " ---"}</MonoText>,
  ];
  if (rows.length === 0) {
    lines.push(<MonoText key={`${title}-empty`}>{"  (no rows)"}</MonoText>);
    return lines;
  }
  const W = 26;
  lines.push(
    <MonoText key={`${title}-col`}>
      {`  ${"#".padStart(3)}  ${rpadCell(bucketColumnLabel, W)} ${"n".padStart(4)}  ${"%all".padStart(5)}  ${"Win%".padStart(6)}  ${"Total".padStart(10)}  ${"Avg".padStart(9)}  Edge`}
    </MonoText>,
  );
  lines.push(
    <MonoText key={`${title}-rule`}>{`  ${"-".repeat(102)}`}</MonoText>,
  );
  for (const r of rows) {
    const pctAll = `${r.pctOfSettled.toFixed(1)}%`;
    lines.push(
      <MonoText key={`${title}-${r.rank}-${r.bucket}`}>
        {`  ${String(r.rank).padStart(3)}  ${rpadCell(r.bucket, W)} ${String(r.count).padStart(4)}  ${pctAll.padStart(5)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}  ${fmtMoney(r.avgPnl).padStart(9)}  ${r.avgEdgePct.toFixed(1)}%`}
      </MonoText>,
    );
  }
  return lines;
}

function highlights(
  label: string,
  trades: Array<{
    pnl: number;
    edgePct: number;
    totalFees: number;
    effectiveEntryPrice: number | null;
    ticker: string;
  }>,
) {
  const lines: React.ReactNode[] = [
    <MonoText key={`${label}-h`}>{"\n  " + label}</MonoText>,
  ];
  for (const t of trades) {
    const ep = t.effectiveEntryPrice;
    const epStr = ep !== null ? ` entry~${ep.toFixed(2)}` : "";
    lines.push(
      <MonoText key={`${label}-${t.ticker}-${t.pnl}`}>
        {`    ${fmtMoney(t.pnl).padStart(10)}  edge ${t.edgePct.toFixed(1).padStart(5)}%${epStr}  fee ${fmtMoney(t.totalFees).padStart(9)}  ${t.ticker.slice(0, 44)}`}
      </MonoText>,
    );
  }
  return lines;
}

function renderCliPrint(model: CliPrintModel): React.ReactNode[] {
  const out: React.ReactNode[] = [];

  out.push(
    <MonoText key="banner-top">{"\n╔══════════════════════════════════════════════════════════╗"}</MonoText>,
  );
  out.push(
    <MonoText key="banner-mid">{"║ KALSHI TRADER — TRADE ANALYSIS                           ║"}</MonoText>,
  );
  out.push(
    <MonoText key="banner-bot">{"╚══════════════════════════════════════════════════════════╝"}</MonoText>,
  );
  out.push(
    <MonoText key="proj">{`  Project:    ${model.projectId}`}</MonoText>,
  );
  out.push(
    <MonoText key="docs">{`  Documents:  ${model.summary.totalDocuments}`}</MonoText>,
  );
  out.push(
    <MonoText key="json">{`  JSON:       ${model.outputPath}`}</MonoText>,
  );

  out.push(<MonoText key="status-h">{"\n--- By status ---"}</MonoText>);
  for (const [k, v] of Object.entries(model.summary.byStatus).sort(
    (a, b) => b[1] - a[1],
  )) {
    out.push(
      <MonoText key={`st-${k}`}>{`  ${k.padEnd(12)} ${v}`}</MonoText>,
    );
  }

  const s = model.settled;
  out.push(<MonoText key="settled-h">{"\n--- Settled performance ---"}</MonoText>);
  if (!s) {
    out.push(
      <MonoText key="settled-none">{"  No settled trades with P&L."}</MonoText>,
    );
  } else {
    out.push(<MonoText key="c">{`  Count:     ${s.count}`}</MonoText>);
    out.push(
      <MonoText key="wlf">{`  W / L / —: ${s.wins} / ${s.losses} / ${s.flat}`}</MonoText>,
    );
    out.push(<MonoText key="wr">{`  Win rate:  ${pct(s.winRate)}`}</MonoText>);
    out.push(<MonoText key="tp">{`  Total P&L: ${fmtMoney(s.totalPnl)}`}</MonoText>);
    out.push(<MonoText key="avg">{`  Avg/trade: ${fmtMoney(s.avgPnl)}`}</MonoText>);
    out.push(
      <MonoText key="fees">{`  Fees:      ${fmtMoney(s.totalFees)}  (${pct(s.feeToCostRatio)} of gross cost)`}</MonoText>,
    );
    out.push(
      <MonoText key="ae">{`  Avg edge:  ${s.avgEdgePct.toFixed(2)}% (reported at entry)`}</MonoText>,
    );
    out.push(
      <MonoText key="wl">{`  Avg win ${fmtMoney(s.avgWin)}  ·  Avg loss ${fmtMoney(s.avgLoss)}`}</MonoText>,
    );
    if (s.avgEdgeWinners !== null || s.avgEdgeLosers !== null) {
      out.push(
        <MonoText key="ew">{`  Edge winners: ${s.avgEdgeWinners?.toFixed(2) ?? "—"}%  ·  losers: ${s.avgEdgeLosers?.toFixed(2) ?? "—"}%`}</MonoText>,
      );
    }
    out.push(...highlights("Worst 5 (settled)", s.worst5));
    out.push(...highlights("Best 5 (settled)", s.best5));
  }

  if (s) {
    out.push(...bucketTable("By reported edge % (settled)", model.buckets.byReportedEdgePct));
    if (model.edgeHighLowNote) {
      out.push(
        <MonoText key="note">{`\n  Note: ${model.edgeHighLowNote}`}</MonoText>,
      );
    }
    out.push(
      ...bucketTable(
        "By effective entry price (settled)",
        model.buckets.byEffectiveEntryPrice,
      ),
    );
    out.push(
      ...bucketTable(
        "By time to market close at entry (settled)",
        model.buckets.byTimeToCloseAtEntry,
      ),
    );
    out.push(
      ...bucketTable("By entry hour (ET, settled)", model.buckets.byEntryHourEt),
    );
    out.push(
      ...bucketTable(
        "By entry hour-of-day ET (settled)",
        model.buckets.byEntryHourOfDayEt,
      ),
    );
    if (model.entryHourOfDayEtRankings) {
      out.push(
        ...rankedTable(
          "Entry hour-of-day ET (settled) — ranked by trade count ↓",
          model.entryHourOfDayEtRankings.byTradeCount,
          "Hour (ET)",
        ),
      );
      out.push(
        ...rankedTable(
          "Entry hour-of-day ET (settled) — ranked by total P&L (best → worst)",
          model.entryHourOfDayEtRankings.byTotalPnlDesc,
          "Hour (ET)",
        ),
      );
    }
    out.push(
      ...bucketTable(
        "By entry day-of-week ET (settled, Mon–Sun)",
        model.buckets.byEntryDayOfWeekEt,
      ),
    );
    if (model.entryDayOfWeekEtRankings) {
      out.push(
        ...rankedTable(
          "Entry day-of-week ET (settled) — most trades first",
          model.entryDayOfWeekEtRankings.mostTradesFirst,
          "Day (ET)",
        ),
      );
      out.push(
        ...rankedTable(
          "Entry day-of-week ET (settled) — least trades first",
          model.entryDayOfWeekEtRankings.leastTradesFirst,
          "Day (ET)",
        ),
      );
    }
    out.push(
      ...bucketTable("By entry date ET (settled)", model.buckets.byEntryDateEt),
    );

    out.push(
      <MonoText key="pfx-h">{"\n--- By asset prefix (settled, best → worst P&L) ---"}</MonoText>,
    );
    out.push(
      <MonoText key="pfx-col">{`  ${"Prefix".padEnd(12)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"P&L".padStart(10)}`}</MonoText>,
    );
    out.push(
      <MonoText key="pfx-rule">{`  ${"-".repeat(42)}`}</MonoText>,
    );
    for (const r of model.byAssetPrefix) {
      out.push(
        <MonoText key={`pfx-${r.prefix}`}>
          {`  ${r.prefix.padEnd(12)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}`}
        </MonoText>,
      );
    }

    out.push(
      <MonoText key="pfx14-h">
        {"\n--- By asset prefix (settled, best → worst P&L) — last 14 days (entry time) ---"}
      </MonoText>,
    );
    out.push(
      <MonoText key="pfx14-meta">
        {`  Entry createdAt >= ${model.assetPrefixLast14DaysMeta.entryCreatedAtGte} (as of ${model.assetPrefixLast14DaysMeta.asOf})`}
      </MonoText>,
    );
    if (model.assetPrefixLast14DaysMeta.settledTradesInWindow === 0) {
      out.push(
        <MonoText key="pfx14-empty">
          {"  (no settled trades with entry in the last 14 days)"}
        </MonoText>,
      );
    } else {
      out.push(
        <MonoText key="pfx14-col">{`  ${"Prefix".padEnd(12)} ${"n".padStart(4)}  ${"Win%".padStart(6)}  ${"P&L".padStart(10)}`}</MonoText>,
      );
      out.push(
        <MonoText key="pfx14-rule">{`  ${"-".repeat(42)}`}</MonoText>,
      );
      for (const r of model.byAssetPrefixLast14Days) {
        out.push(
          <MonoText key={`pfx14-${r.prefix}`}>
            {`  ${r.prefix.padEnd(12)} ${String(r.count).padStart(4)}  ${pct(r.winRate).padStart(6)}  ${fmtMoney(r.totalPnl).padStart(10)}`}
          </MonoText>,
        );
      }
    }
  }

  out.push(<MonoText key="pad">{"\n"}</MonoText>);
  return out;
}

export default function TradeAnalysisScreen() {
  const recentTrades = useSelector((s: RootState) => s.trades.recentTrades);
  const fullHistoryTrades = useSelector(
    (s: RootState) => s.trades.fullHistoryTrades,
  );
  const trades = fullHistoryTrades ?? recentTrades;
  const tabBarHeight = useBottomTabBarHeight();

  const model = useMemo(
    () =>
      buildCliPrintModel(trades as CliTradeRecord[], {
        projectId: firebaseConfig.projectId,
        outputPath: "(live)",
      }),
    [trades],
  );

  const lines = useMemo(() => renderCliPrint(model), [model]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: tabBarHeight + 32 },
      ]}
      nestedScrollEnabled
    >
      <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator>
        <View style={styles.wide}>{lines}</View>
      </ScrollView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    paddingVertical: 16,
    maxWidth: 1200,
    alignSelf: "center",
    width: "100%",
  },
  wide: { paddingHorizontal: 16, minWidth: 720 },
  mono: {
    fontFamily: "monospace",
    color: "#d1d5db",
    fontSize: 11,
    lineHeight: 15,
  },
});

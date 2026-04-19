import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  type TextStyle,
} from "react-native";
import {
  fmtMoney,
  pct,
  type BucketRow,
  type RankedEntryHourRow,
} from "@kalshi/cli-trade-analysis";

const TABLE_MIN_WIDTH = 720;

function cell(
  children: string,
  width: number,
  extra?: TextStyle,
): React.ReactElement {
  return (
    <Text style={[styles.cell, { width }, extra]} numberOfLines={1}>
      {children}
    </Text>
  );
}

export function BucketTable({
  title,
  rows,
  note,
}: {
  title: string;
  rows: BucketRow[];
  note?: string;
}) {
  const data = rows.filter((r) => r.count > 0);
  return (
    <AnalyticsTableShell title={title} note={note}>
      {data.length === 0 ? (
        <Text style={styles.empty}>(no rows)</Text>
      ) : (
        <>
          <View style={[styles.row, styles.headerRow]}>
            {cell("Bucket", 140)}
            {cell("n", 36, styles.num)}
            {cell("Win%", 52, styles.num)}
            {cell("Total", 72, styles.num)}
            {cell("Avg", 64, styles.num)}
            <Text style={[styles.cell, styles.edgeCol]}>Edge</Text>
          </View>
          {data.map((r) => (
            <View key={r.bucket} style={styles.row}>
              <Text style={[styles.cell, { width: 140 }]} numberOfLines={2}>
                {r.bucket}
              </Text>
              {cell(String(r.count), 36, styles.num)}
              {cell(pct(r.winRate), 52, styles.num)}
              {cell(fmtMoney(r.totalPnl), 72, styles.num)}
              {cell(fmtMoney(r.avgPnl), 64, styles.num)}
              <Text style={[styles.cell, styles.edgeCol]}>
                {r.avgEdgePct.toFixed(1)}%
              </Text>
            </View>
          ))}
        </>
      )}
    </AnalyticsTableShell>
  );
}

export function RankedTable({
  title,
  rows,
  bucketColumnLabel,
  note,
}: {
  title: string;
  rows: RankedEntryHourRow[];
  bucketColumnLabel: string;
  note?: string;
}) {
  return (
    <AnalyticsTableShell title={title} note={note}>
      {rows.length === 0 ? (
        <Text style={styles.empty}>(no rows)</Text>
      ) : (
        <>
          <View style={[styles.row, styles.headerRow]}>
            {cell("#", 28, styles.num)}
            {cell(bucketColumnLabel, 140)}
            {cell("n", 36, styles.num)}
            {cell("%all", 44, styles.num)}
            {cell("Win%", 52, styles.num)}
            {cell("Total", 72, styles.num)}
            {cell("Avg", 64, styles.num)}
            <Text style={[styles.cell, styles.edgeCol]}>Edge</Text>
          </View>
          {rows.map((r) => (
            <View key={`${r.rank}-${r.bucket}`} style={styles.row}>
              {cell(String(r.rank), 28, styles.num)}
              <Text style={[styles.cell, { width: 140 }]} numberOfLines={2}>
                {r.bucket}
              </Text>
              {cell(String(r.count), 36, styles.num)}
              {cell(`${r.pctOfSettled.toFixed(1)}%`, 44, styles.num)}
              {cell(pct(r.winRate), 52, styles.num)}
              {cell(fmtMoney(r.totalPnl), 72, styles.num)}
              {cell(fmtMoney(r.avgPnl), 64, styles.num)}
              <Text style={[styles.cell, styles.edgeCol]}>
                {r.avgEdgePct.toFixed(1)}%
              </Text>
            </View>
          ))}
        </>
      )}
    </AnalyticsTableShell>
  );
}

function AnalyticsTableShell({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.shell}>
      <Text style={styles.shellTitle}>{title}</Text>
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator nestedScrollEnabled>
        <View style={{ minWidth: TABLE_MIN_WIDTH }}>{children}</View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    marginTop: 10,
  },
  shellTitle: {
    color: "#d1d5db",
    fontSize: 11,
    fontFamily: "monospace",
    fontWeight: "600",
    marginBottom: 6,
  },
  note: {
    color: "#9ca3af",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 6,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#374151",
    gap: 4,
  },
  headerRow: {
    backgroundColor: "#1f2937",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#4b5563",
  },
  cell: {
    color: "#d1d5db",
    fontSize: 10,
    fontFamily: "monospace",
  },
  num: {
    textAlign: "right",
  },
  edgeCol: {
    flex: 1,
    minWidth: 48,
    color: "#d1d5db",
    fontSize: 10,
    fontFamily: "monospace",
  },
  empty: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
    fontStyle: "italic",
  },
});

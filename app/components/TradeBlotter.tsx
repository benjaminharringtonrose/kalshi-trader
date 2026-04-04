import React from "react";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import type { TradeRecord } from "../lib/types";

function isOpenTrade(t: TradeRecord): boolean {
  return t.status === "open" || t.status === "partial";
}

function StatusBadge({ status }: { status: string }) {
  const color =
    status === "open"
      ? "#3b82f6"
      : status === "settled"
        ? "#10b981"
        : status === "failed"
          ? "#ef4444"
          : "#f59e0b";
  return (
    <View style={[styles.statusBadge, { backgroundColor: color + "20" }]}>
      <Text style={[styles.statusText, { color }]}>{status.toUpperCase()}</Text>
    </View>
  );
}

function ColumnHeaders() {
  return (
    <View style={[styles.tradeRow, styles.headerRow]}>
      <View style={styles.tradeLeft}>
        <Text style={styles.headerLabel}>Ticker</Text>
      </View>
      <Text style={[styles.headerLabel, { width: 30 }]}>Side</Text>
      <Text style={[styles.headerLabel, { width: 50 }]}>Qty</Text>
      <Text style={[styles.headerLabel, { width: 55, textAlign: "right" }]}>Cost</Text>
      <Text style={[styles.headerLabel, { width: 55, textAlign: "right" }]}>P&amp;L</Text>
      <View style={styles.statusBadge}>
        <Text style={[styles.headerLabel, { minWidth: 45, textAlign: "center" }]}>Status</Text>
      </View>
    </View>
  );
}

function TradeRow({ trade }: { trade: TradeRecord }) {
  const side =
    trade.yesContracts > 0 && trade.noContracts > 0
      ? "ARB"
      : trade.yesContracts > 0
        ? "YES"
        : "NO";

  const contracts =
    side === "ARB"
      ? `${trade.yesContracts}Y + ${trade.noContracts}N`
      : `${Math.max(trade.yesContracts, trade.noContracts)}`;

  return (
    <View style={styles.tradeRow}>
      <View style={styles.tradeLeft}>
        {trade.strategy && (
          <View style={styles.stratBadge}>
            <Text style={styles.stratText}>{trade.strategy}</Text>
          </View>
        )}
        <Text style={styles.tradeTicker} numberOfLines={1}>
          {trade.ticker}
        </Text>
      </View>
      <Text style={styles.tradeSide}>{side}</Text>
      <Text style={styles.tradeContracts}>{contracts}</Text>
      <Text style={styles.tradeCost}>${trade.totalCost.toFixed(2)}</Text>
      <Text
        style={[
          styles.tradePnl,
          trade.pnl !== null
            ? { color: trade.pnl >= 0 ? "#10b981" : "#ef4444" }
            : {},
        ]}
      >
        {trade.pnl !== null ? `$${trade.pnl.toFixed(2)}` : "--"}
      </Text>
      <StatusBadge status={trade.status} />
    </View>
  );
}

export default function TradeBlotter() {
  const trades = useSelector((s: RootState) => s.trades.trades);

  const openTrades = trades.filter(isOpenTrade);
  const closedTrades = trades.filter((t) => !isOpenTrade(t));

  return (
    <View style={styles.container}>
      <Text style={styles.title}>TRADE BLOTTER</Text>

      {openTrades.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>
            OPEN ({openTrades.length})
          </Text>
          <ColumnHeaders />
          {openTrades.map((t) => (
            <TradeRow key={t.id} trade={t} />
          ))}
        </>
      )}

      <Text style={[styles.sectionTitle, { marginTop: openTrades.length > 0 ? 10 : 0 }]}>
        CLOSED ({closedTrades.length})
      </Text>
      <ScrollView style={styles.scrollArea}>
        {closedTrades.length > 0 && <ColumnHeaders />}
        {closedTrades.map((t) => (
          <TradeRow key={t.id} trade={t} />
        ))}
        {closedTrades.length === 0 && (
          <Text style={styles.empty}>No closed trades</Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#111827",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#1f2937",
  },
  title: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  sectionTitle: {
    color: "#6b7280",
    fontSize: 10,
    fontWeight: "600",
    marginBottom: 4,
    fontFamily: "monospace",
  },
  scrollArea: {
    maxHeight: 300,
  },
  headerRow: {
    borderBottomColor: "#374151",
    paddingVertical: 6,
  },
  headerLabel: {
    color: "#6b7280",
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  tradeRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#1f2937",
    gap: 6,
  },
  tradeLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flex: 1,
  },
  stratBadge: {
    backgroundColor: "#1e3a5f",
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
  },
  stratText: {
    color: "#60a5fa",
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  tradeTicker: {
    color: "#d1d5db",
    fontSize: 11,
    flex: 1,
    fontFamily: "monospace",
  },
  tradeSide: {
    color: "#9ca3af",
    fontSize: 10,
    width: 30,
    fontFamily: "monospace",
  },
  tradeContracts: {
    color: "#9ca3af",
    fontSize: 10,
    width: 50,
    fontFamily: "monospace",
  },
  tradeCost: {
    color: "#9ca3af",
    fontSize: 10,
    width: 55,
    textAlign: "right",
    fontFamily: "monospace",
  },
  tradePnl: {
    color: "#6b7280",
    fontSize: 10,
    width: 55,
    textAlign: "right",
    fontWeight: "600",
    fontFamily: "monospace",
  },
  statusBadge: {
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
    minWidth: 45,
    alignItems: "center",
  },
  statusText: {
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  empty: {
    color: "#6b7280",
    fontSize: 11,
    fontFamily: "monospace",
    paddingVertical: 4,
  },
});

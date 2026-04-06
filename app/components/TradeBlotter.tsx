import React, { useState } from "react";
import { View, Text, ScrollView, StyleSheet, Pressable, ActivityIndicator } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import type { TradeRecord } from "../lib/types";
import { useSendCommandMutation } from "../store/commandsApi";

function isOpenTrade(t: TradeRecord): boolean {
  return t.status === "open" || t.status === "partial";
}

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatClose(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString([], {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Flex proportions for each column. */
const col = {
  opened: 3,
  ticker: 2.5,
  title: 6,
  close: 5,
  yes: 4,
  no: 4,
  edge: 3,
  cost: 3.5,
  fees: 3,
  pnl: 3.5,
  status: 3.5,
} as const;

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
      <Text style={[styles.headerLabel, { flex: col.opened }]}>Open</Text>
      <Text style={[styles.headerLabel, { flex: col.ticker }]}>Ticker</Text>
      <Text style={[styles.headerLabel, { flex: col.title }]}>Market</Text>
      <Text style={[styles.headerLabel, { flex: col.close }]}>Closes</Text>
      <Text style={[styles.headerLabel, { flex: col.yes, textAlign: "right" }]}>
        YES
      </Text>
      <Text style={[styles.headerLabel, { flex: col.no, textAlign: "right" }]}>
        NO
      </Text>
      <Text style={[styles.headerLabel, { flex: col.edge, textAlign: "right" }]}>
        Edge
      </Text>
      <Text style={[styles.headerLabel, { flex: col.cost, textAlign: "right" }]}>
        Cost
      </Text>
      <Text style={[styles.headerLabel, { flex: col.fees, textAlign: "right" }]}>
        Fee
      </Text>
      <Text style={[styles.headerLabel, { flex: col.pnl, textAlign: "right" }]}>
        P&amp;L
      </Text>
      <View style={{ flex: col.status, alignItems: "flex-end" }}>
        <Text style={styles.headerLabel}>Status</Text>
      </View>
    </View>
  );
}

function TradeRow({ trade }: { trade: TradeRecord }) {
  const yesLeg =
    trade.yesContracts > 0
      ? `${trade.yesContracts}@${trade.yesPrice.toFixed(2)}`
      : "—";
  const noLeg =
    trade.noContracts > 0
      ? `${trade.noContracts}@${trade.noPrice.toFixed(2)}`
      : "—";

  return (
    <View style={styles.tradeRow}>
      <Text style={[styles.cellMuted, { flex: col.opened }]}>
        {formatShortTime(trade.createdAt)}
      </Text>
      <Text style={[styles.tradeTicker, { flex: col.ticker }]} numberOfLines={2}>
        {trade.ticker.replace(/^KX/, "").replace(/\d.*$/, "")}
      </Text>
      <Text style={[styles.cellTitle, { flex: col.title }]} numberOfLines={2}>
        {(trade.title || "—").replace(/\s*\/\s*[Tt]arget [Pp]rice:\s*TBD/g, "").replace(/[Tt]arget [Pp]rice:\s*/g, "Above ").replace(/(\$[\d,]+\.?\d*)$/, "$1?")}
      </Text>
      <Text style={[styles.cellMuted, { flex: col.close }]} numberOfLines={2}>
        {formatClose(trade.marketCloseAt)}
      </Text>
      <Text style={[styles.cellNum, { flex: col.yes }]} numberOfLines={1}>
        {yesLeg}
      </Text>
      <Text style={[styles.cellNum, { flex: col.no }]} numberOfLines={1}>
        {noLeg}
      </Text>
      <Text
        style={[
          styles.cellEdge,
          { flex: col.edge },
          trade.edgePct < 0 ? { color: "#f87171" } : {},
        ]}
      >
        {trade.edgePct >= 0 ? "+" : ""}
        {trade.edgePct.toFixed(1)}%
      </Text>
      <Text style={[styles.cellNum, { flex: col.cost }]}>
        ${trade.totalCost.toFixed(2)}
      </Text>
      <Text style={[styles.cellNum, { flex: col.fees }]}>
        ${trade.totalFees.toFixed(2)}
      </Text>
      <Text
        style={[
          styles.cellNum,
          styles.tradePnl,
          { flex: col.pnl },
          trade.pnl !== null
            ? { color: trade.pnl >= 0 ? "#10b981" : "#ef4444" }
            : {},
        ]}
      >
        {trade.pnl !== null ? `$${trade.pnl.toFixed(2)}` : "—"}
      </Text>
      <View style={{ flex: col.status, alignItems: "flex-end" }}>
        <StatusBadge status={trade.status} />
      </View>
    </View>
  );
}

export default function TradeBlotter() {
  const trades = useSelector((s: RootState) => s.trades.trades);
  const [sendCommand] = useSendCommandMutation();
  const [reconciling, setReconciling] = useState(false);
  const [reconcileMsg, setReconcileMsg] = useState<string | null>(null);

  const handleReconcile = async () => {
    setReconciling(true);
    setReconcileMsg(null);
    try {
      const res = await sendCommand({ command: "reconcile_pnl" }).unwrap();
      setReconcileMsg(res.message);
    } catch {
      setReconcileMsg("Reconcile failed");
    } finally {
      setReconciling(false);
      setTimeout(() => setReconcileMsg(null), 5000);
    }
  };

  const openTrades = trades.filter(isOpenTrade);
  const closedTrades = trades.filter((t) => !isOpenTrade(t));

  const tableMinWidth = 620;

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>TRADE BLOTTER</Text>
        <View style={styles.reconcileArea}>
          {reconcileMsg && <Text style={styles.reconcileMsg}>{reconcileMsg}</Text>}
          <Pressable
            style={[styles.reconcileBtn, reconciling && { opacity: 0.5 }]}
            onPress={handleReconcile}
            disabled={reconciling}
          >
            {reconciling ? (
              <ActivityIndicator size="small" color="#60a5fa" />
            ) : (
              <Text style={styles.reconcileBtnText}>Reconcile P&L</Text>
            )}
          </Pressable>
        </View>
      </View>

      {openTrades.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>
            OPEN ({openTrades.length})
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ flexGrow: 1, minWidth: tableMinWidth }}>
            <View style={{ flex: 1 }}>
              <ColumnHeaders />
              {openTrades.map((t) => (
                <TradeRow key={t.id} trade={t} />
              ))}
            </View>
          </ScrollView>
        </>
      )}

      <Text style={[styles.sectionTitle, { marginTop: openTrades.length > 0 ? 10 : 0 }]}>
        CLOSED ({closedTrades.length})
      </Text>
      <ScrollView style={styles.scrollArea}>
        {closedTrades.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ flexGrow: 1, minWidth: tableMinWidth }}>
            <View style={{ flex: 1 }}>
              <ColumnHeaders />
              {closedTrades.map((t) => (
                <TradeRow key={t.id} trade={t} />
              ))}
            </View>
          </ScrollView>
        ) : (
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
  titleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  title: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  reconcileArea: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  reconcileBtn: {
    backgroundColor: "#1e3a5f",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  reconcileBtnText: {
    color: "#60a5fa",
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  reconcileMsg: {
    color: "#9ca3af",
    fontSize: 9,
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
    maxHeight: 320,
  },
  headerRow: {
    borderBottomColor: "#374151",
    paddingVertical: 6,
  },
  headerLabel: {
    color: "#6b7280",
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  tradeRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: "#1f2937",
    gap: 6,
  },
  stratBadge: {
    backgroundColor: "#1e3a5f",
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: 3,
    maxWidth: 64,
    flexShrink: 0,
  },
  stratText: {
    color: "#60a5fa",
    fontSize: 8,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  tradeTicker: {
    color: "#d1d5db",
    fontSize: 9,
    fontFamily: "monospace",
  },
  cellTitle: {
    color: "#9ca3af",
    fontSize: 9,
    fontFamily: "monospace",
  },
  cellMuted: {
    color: "#6b7280",
    fontSize: 9,
    fontFamily: "monospace",
  },
  cellNum: {
    color: "#9ca3af",
    fontSize: 9,
    textAlign: "right",
    fontFamily: "monospace",
  },
  cellEdge: {
    color: "#34d399",
    fontSize: 9,
    textAlign: "right",
    fontFamily: "monospace",
  },
  tradePnl: {
    fontWeight: "600",
  },
  statusBadge: {
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
    alignItems: "center",
  },
  statusText: {
    fontSize: 8,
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

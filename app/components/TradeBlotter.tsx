import React, { useState, useMemo } from "react";
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import type { TradeRecord } from "../lib/types";
import { useSendCommandMutation } from "../store/commandsApi";
import { RECENT_TRADES_LISTENER_LIMIT } from "../store/tradesSlice";
import {
  isOpenTrade,
  formatShortTime,
  formatClose,
  tradeBlotterColLayout,
  predictedMaxWinPnl,
} from "./utils/tradeBlotter";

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
      <Text style={[styles.headerLabel, tradeBlotterColLayout("opened")]}>
        Open
      </Text>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("ticker")]}>
        Ticker
      </Text>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("title")]}>
        Market
      </Text>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("close")]}>
        Closes
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("yes"),
          styles.cellRight,
        ]}
      >
        YES
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("no"),
          styles.cellRight,
        ]}
      >
        NO
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("edge"),
          styles.cellRight,
        ]}
      >
        Edge
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("cost"),
          styles.cellRight,
        ]}
      >
        Cost
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("fees"),
          styles.cellRight,
        ]}
      >
        Fee
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("pnl"),
          styles.cellRight,
        ]}
      >
        P&L
      </Text>
      <View style={[tradeBlotterColLayout("status"), styles.statusCol]}>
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
  const maxWin = predictedMaxWinPnl(trade);

  return (
    <View style={styles.tradeRow}>
      <Text style={[styles.cellMuted, tradeBlotterColLayout("opened")]}>
        {formatShortTime(trade.createdAt)}
      </Text>
      <Text
        style={[styles.tradeTicker, tradeBlotterColLayout("ticker")]}
        numberOfLines={2}
      >
        {trade.ticker.replace(/^KX/, "").replace(/\d.*$/, "")}
      </Text>
      <Text
        style={[styles.cellTitle, tradeBlotterColLayout("title")]}
        numberOfLines={2}
      >
        {(trade.title || "—")
          .replace(/\s*\/\s*[Tt]arget [Pp]rice:\s*TBD/g, "")
          .replace(/[Tt]arget [Pp]rice:\s*/g, "Above ")
          .replace(/(\$[\d,]+\.?\d*)$/, "$1?")}
      </Text>
      <Text
        style={[styles.cellMuted, tradeBlotterColLayout("close")]}
        numberOfLines={2}
      >
        {formatClose(trade.marketCloseAt)}
      </Text>
      <Text
        style={[styles.cellNum, tradeBlotterColLayout("yes")]}
        numberOfLines={1}
      >
        {yesLeg}
      </Text>
      <Text
        style={[styles.cellNum, tradeBlotterColLayout("no")]}
        numberOfLines={1}
      >
        {noLeg}
      </Text>
      <Text
        style={[
          styles.cellEdge,
          tradeBlotterColLayout("edge"),
          trade.edgePct < 0 ? { color: "#f87171" } : {},
        ]}
      >
        {trade.edgePct >= 0 ? "+" : ""}
        {trade.edgePct.toFixed(1)}%
      </Text>
      <Text style={[styles.cellNum, tradeBlotterColLayout("cost")]}>
        ${trade.totalCost.toFixed(2)}
      </Text>
      <Text style={[styles.cellNum, tradeBlotterColLayout("fees")]}>
        ${trade.totalFees.toFixed(2)}
      </Text>
      <Text
        style={[
          styles.cellNum,
          styles.tradePnl,
          tradeBlotterColLayout("pnl"),
          trade.pnl !== null
            ? { color: trade.pnl >= 0 ? "#10b981" : "#ef4444" }
            : maxWin !== null
              ? { color: "#9ca3af" }
              : {},
        ]}
      >
        {trade.pnl !== null
          ? `$${trade.pnl.toFixed(2)}`
          : maxWin !== null
            ? `${maxWin >= 0 ? "+" : ""}$${maxWin.toFixed(2)}`
            : "—"}
      </Text>
      <View style={[tradeBlotterColLayout("status"), styles.statusCol]}>
        <StatusBadge status={trade.status} />
      </View>
    </View>
  );
}

export default function TradeBlotter() {
  const trades = useSelector((s: RootState) => s.trades.recentTrades);
  const [sendCommand] = useSendCommandMutation();
  const [reconciling, setReconciling] = useState(false);
  const [syncingKalshi, setSyncingKalshi] = useState(false);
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

  const handleSyncKalshiApp = async () => {
    setSyncingKalshi(true);
    setReconcileMsg(null);
    try {
      const res = await sendCommand({
        command: "sync_kalshi_app_trades",
      }).unwrap();
      setReconcileMsg(res.message);
    } catch {
      setReconcileMsg("Kalshi sync failed");
    } finally {
      setSyncingKalshi(false);
      setTimeout(() => setReconcileMsg(null), 5000);
    }
  };

  const openTrades = trades.filter(isOpenTrade);
  const closedTrades = trades.filter((t) => !isOpenTrade(t));

  const totalPossibleOpenPnl = useMemo(() => {
    let s = 0;
    for (const t of openTrades) {
      const m = predictedMaxWinPnl(t);
      if (m !== null) s += m;
    }
    return Math.round(s * 100) / 100;
  }, [openTrades]);

  const { width: windowW } = useWindowDimensions();
  /** Match ControlsDashboard: stack action buttons vertically on phones. */
  const slimScreen = windowW <= 430;
  /** Wide enough for column mins + gaps; never shrink to viewport (that broke flex layout). */
  const tableWidth = Math.max(760, windowW - 32);

  const tableScrollContent = {
    minWidth: tableWidth,
    width: tableWidth,
  };

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <View>
          <Text style={styles.title}>TRADE BLOTTER</Text>
          <Text style={styles.blotterHint}>
            Last {RECENT_TRADES_LISTENER_LIMIT} trades (live, by created time)
          </Text>
        </View>
        <View
          style={[
            styles.reconcileArea,
            slimScreen && styles.reconcileAreaStacked,
          ]}
        >
          {reconcileMsg && (
            <Text
              style={[
                styles.reconcileMsg,
                slimScreen && styles.reconcileMsgStacked,
              ]}
            >
              {reconcileMsg}
            </Text>
          )}
          <Pressable
            style={[styles.reconcileBtn, reconciling && { opacity: 0.5 }]}
            onPress={handleReconcile}
            disabled={reconciling || syncingKalshi}
          >
            {reconciling ? (
              <ActivityIndicator size="small" color="#60a5fa" />
            ) : (
              <Text style={styles.reconcileBtnText}>Reconcile P&L</Text>
            )}
          </Pressable>
          <Pressable
            style={[styles.reconcileBtn, syncingKalshi && { opacity: 0.5 }]}
            onPress={handleSyncKalshiApp}
            disabled={syncingKalshi || reconciling}
          >
            {syncingKalshi ? (
              <ActivityIndicator size="small" color="#60a5fa" />
            ) : (
              <Text style={styles.reconcileBtnText}>Sync Kalshi app</Text>
            )}
          </Pressable>
        </View>
      </View>

      {openTrades.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>OPEN ({openTrades.length})</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator
            contentContainerStyle={tableScrollContent}
          >
            <View style={tableScrollContent}>
              <ColumnHeaders />
              {openTrades.map((t) => (
                <TradeRow key={t.id} trade={t} />
              ))}
            </View>
          </ScrollView>
          <View style={styles.openTotalRow}>
            <Text style={styles.openTotalPossiblePnl} numberOfLines={1}>
              TOTAL: {totalPossibleOpenPnl >= 0 ? "+" : ""}$
              {totalPossibleOpenPnl.toFixed(2)}
            </Text>
          </View>
        </>
      )}

      <Text
        style={[
          styles.sectionTitle,
          { marginTop: openTrades.length > 0 ? 10 : 0 },
        ]}
      >
        CLOSED ({closedTrades.length})
      </Text>
      <ScrollView style={styles.scrollArea}>
        {closedTrades.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator
            contentContainerStyle={tableScrollContent}
          >
            <View style={tableScrollContent}>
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
    alignItems: "flex-start",
    marginBottom: 8,
  },
  title: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  blotterHint: {
    color: "#6b7280",
    fontSize: 9,
    fontFamily: "monospace",
    marginTop: 2,
  },
  reconcileArea: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  reconcileAreaStacked: {
    flexDirection: "column",
    alignItems: "flex-end",
    gap: 6,
  },
  reconcileMsgStacked: {
    textAlign: "right",
  },
  reconcileBtn: {
    backgroundColor: "#1e3a5f",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    minWidth: 100,
    alignItems: "center",
    justifyContent: "center",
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
  openTotalRow: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    marginTop: 6,
    paddingRight: 4,
    minHeight: 18,
  },
  openTotalPossiblePnl: {
    color: "#6b7280",
    fontSize: 8,
    fontWeight: "600",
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
  cellRight: {
    textAlign: "right",
  },
  statusCol: {
    alignItems: "flex-end",
    justifyContent: "center",
  },
  tradeRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: "#1f2937",
    gap: 6,
    width: "100%",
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

import React, { useState, useMemo } from "react";
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import type { TradeRecord } from "../lib/types";
import { useSendCommandMutation } from "../store/commandsApi";
import { RECENT_TRADES_LISTENER_LIMIT } from "../store/tradesSlice";
import { theme } from "../lib/theme";
import {
  isOpenSectionTrade,
  isPendingTrade,
  formatBlotterLeg,
  formatBlotterMoney,
  formatShortTime,
  formatClose,
  tradeBlotterColLayout,
  predictedMaxWinPnl,
  roundToDecimals,
} from "./utils/tradeBlotter";
import ActionButton from "./ActionButton";
import { useToast } from "../context/ToastContext";

function StatusBadge({ status }: { status: string }) {
  const color =
    status === "open"
      ? theme.info
      : status === "settled"
        ? theme.success
        : status === "failed"
          ? theme.error
          : status === "pending"
            ? theme.purple
            : theme.warning;
  return (
    <View style={[styles.statusBadge, { backgroundColor: `${color}20` }]}>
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
      ? formatBlotterLeg(trade.yesContracts, trade.yesPrice)
      : "—";
  const noLeg =
    trade.noContracts > 0
      ? formatBlotterLeg(trade.noContracts, trade.noPrice)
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
          trade.edgePct < 0 ? { color: theme.errorSoft } : {},
        ]}
      >
        {trade.edgePct >= 0 ? "+" : ""}
        {roundToDecimals(trade.edgePct, 1).toFixed(1)}%
      </Text>
      <Text style={[styles.cellNum, tradeBlotterColLayout("cost")]}>
        ${formatBlotterMoney(trade.totalCost)}
      </Text>
      <Text style={[styles.cellNum, tradeBlotterColLayout("fees")]}>
        ${formatBlotterMoney(trade.totalFees)}
      </Text>
      <Text
        style={[
          styles.cellNum,
          styles.tradePnl,
          tradeBlotterColLayout("pnl"),
          trade.pnl !== null
            ? { color: trade.pnl >= 0 ? theme.success : theme.error }
            : maxWin !== null
              ? { color: theme.textMuted }
              : {},
        ]}
      >
        {trade.pnl !== null
          ? `$${formatBlotterMoney(trade.pnl)}`
          : maxWin !== null
            ? `${maxWin >= 0 ? "+" : ""}$${formatBlotterMoney(maxWin)}`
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
  const { showToast } = useToast();
  const [reconciling, setReconciling] = useState(false);
  const [syncingKalshi, setSyncingKalshi] = useState(false);

  const handleReconcile = async () => {
    setReconciling(true);
    try {
      const res = await sendCommand({ command: "reconcile_pnl" }).unwrap();
      showToast({ message: res.message, type: "success" });
    } catch {
      showToast({ message: "Reconcile P&L failed", type: "error" });
    } finally {
      setReconciling(false);
    }
  };

  const handleSyncKalshiApp = async () => {
    setSyncingKalshi(true);
    try {
      const res = await sendCommand({
        command: "sync_kalshi_app_trades",
      }).unwrap();
      showToast({ message: res.message, type: "success" });
    } catch {
      showToast({ message: "Kalshi app sync failed", type: "error" });
    } finally {
      setSyncingKalshi(false);
    }
  };

  const openTrades = trades.filter(isOpenSectionTrade);
  const pendingTrades = trades.filter(isPendingTrade);
  const closedTrades = trades.filter(
    (t) => t.status === "settled" || t.status === "failed",
  );

  const totalPossibleOpenPnl = useMemo(() => {
    let s = 0;
    for (const t of openTrades) {
      const m = predictedMaxWinPnl(t);
      if (m !== null) s += m;
    }
    return Math.round(s * 100) / 100;
  }, [openTrades]);

  const totalPossiblePendingPnl = useMemo(() => {
    let s = 0;
    for (const t of pendingTrades) {
      const m = predictedMaxWinPnl(t);
      if (m !== null) s += m;
    }
    return Math.round(s * 100) / 100;
  }, [pendingTrades]);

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
          <ActionButton
            label="Reconcile P&L"
            onPress={handleReconcile}
            loading={reconciling}
            disabled={syncingKalshi}
          />
          <ActionButton
            label="Sync Kalshi app"
            onPress={handleSyncKalshiApp}
            loading={syncingKalshi}
            disabled={reconciling}
          />
        </View>
      </View>

      <Text style={styles.sectionTitle}>OPEN ({openTrades.length})</Text>
      <ScrollView style={styles.scrollArea}>
        {openTrades.length > 0 ? (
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
        ) : (
          <Text style={styles.empty}>No open trades</Text>
        )}
        {openTrades.length > 0 && (
          <View style={styles.openTotalRow}>
            <Text style={styles.openTotalPossiblePnl} numberOfLines={1}>
              TOTAL: {totalPossibleOpenPnl >= 0 ? "+" : ""}$
              {totalPossibleOpenPnl.toFixed(2)}
            </Text>
          </View>
        )}
      </ScrollView>

      <Text style={[styles.sectionTitle, { marginTop: 10 }]}>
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

      <Text
        style={[
          styles.sectionTitle,
          { marginTop: 10 },
        ]}
      >
        PENDING ({pendingTrades.length})
      </Text>
      <ScrollView style={styles.scrollArea}>
        {pendingTrades.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator
            contentContainerStyle={tableScrollContent}
          >
            <View style={tableScrollContent}>
              <ColumnHeaders />
              {pendingTrades.map((t) => (
                <TradeRow key={t.id} trade={t} />
              ))}
            </View>
          </ScrollView>
        ) : (
          <Text style={styles.empty}>No pending trades</Text>
        )}
        {pendingTrades.length > 0 && (
          <View style={styles.openTotalRow}>
            <Text style={styles.openTotalPossiblePnl} numberOfLines={1}>
              TOTAL: {totalPossiblePendingPnl >= 0 ? "+" : ""}$
              {totalPossiblePendingPnl.toFixed(2)}
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.panel,
    padding: 12,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.border,
  },
  titleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 8,
  },
  title: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  blotterHint: {
    color: theme.textSubtle,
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
  openTotalRow: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    paddingRight: 4,
    minHeight: 18,
  },
  openTotalPossiblePnl: {
    color: theme.textSubtle,
    fontSize: 8,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  sectionTitle: {
    color: theme.textSubtle,
    fontSize: 10,
    fontWeight: "600",
    marginBottom: 4,
    fontFamily: "monospace",
  },
  scrollArea: {
    maxHeight: 320,
  },
  headerRow: {
    borderBottomColor: theme.borderStrong,
    paddingVertical: 6,
  },
  headerLabel: {
    color: theme.textSubtle,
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
    borderBottomColor: theme.border,
    gap: 6,
    width: "100%",
  },
  stratBadge: {
    backgroundColor: theme.accentMutedBg,
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: 3,
    maxWidth: 64,
    flexShrink: 0,
  },
  stratText: {
    color: theme.accent,
    fontSize: 8,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  tradeTicker: {
    color: theme.textSecondary,
    fontSize: 9,
    fontFamily: "monospace",
  },
  cellTitle: {
    color: theme.textMuted,
    fontSize: 9,
    fontFamily: "monospace",
  },
  cellMuted: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
  },
  cellNum: {
    color: theme.textMuted,
    fontSize: 9,
    textAlign: "right",
    fontFamily: "monospace",
  },
  cellEdge: {
    color: theme.successMuted,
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
    color: theme.textSubtle,
    fontSize: 11,
    fontFamily: "monospace",
    paddingVertical: 4,
  },
});

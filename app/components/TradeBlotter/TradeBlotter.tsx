import React, { useState, useMemo, FC, memo } from "react";
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { useSelector } from "react-redux";
import { selectRecentTrades } from "../../store/selectors";
import { useSendCommandMutation } from "../../store/commandsApi";
import { RECENT_TRADES_LISTENER_LIMIT } from "../../store/tradesSlice";
import { theme } from "../../utils/theme";
import {
  isOpenSectionTrade,
  isPendingTrade,
  predictedMaxWinPnl,
} from "./utils";
import ActionButton from "../ActionButton/ActionButton";
import { useToast } from "../../context/ToastContext";
import ColumnHeaders from "./ColumnHeaders";
import TradeRow from "./TradeRow";

const TradeBlotter: FC = () => {
  const trades = useSelector(selectRecentTrades);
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

      <Text style={[styles.sectionTitle, { marginTop: 10 }]}>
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
};

export default memo(TradeBlotter);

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

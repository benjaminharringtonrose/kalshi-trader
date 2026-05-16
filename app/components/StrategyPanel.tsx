import React, { useMemo } from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { theme } from "../lib/theme";

const COMPACT_STATS_MAX_WIDTH = 480;

export default function StrategyPanel() {
  const { width } = useWindowDimensions();
  const compactStats = width < COMPACT_STATS_MAX_WIDTH;

  const recentTrades = useSelector((s: RootState) => s.trades.recentTrades);
  const fullHistoryTrades = useSelector(
    (s: RootState) => s.trades.fullHistoryTrades,
  );
  const trades = fullHistoryTrades ?? recentTrades;
  const status = useSelector((s: RootState) => s.bot.status);
  const cfg = useSelector((s: RootState) => s.bot.config);
  const isPaper =
    typeof status?.paperTradeOverride === "boolean"
      ? status.paperTradeOverride
      : (cfg?.paperTrade ?? true);

  const stats = useMemo(() => {
    const settled = trades.filter(
      (t) =>
        t.status === "settled" &&
        t.pnl !== null &&
        (t.paperTrade === undefined || t.paperTrade === isPaper),
    );
    if (settled.length === 0) return null;
    const wins = settled.filter((t) => t.pnl! > 0).length;
    const losses = settled.filter((t) => t.pnl! < 0).length;
    const totalPnl = settled.reduce((sum, t) => sum + t.pnl!, 0);
    const avgPnl = totalPnl / settled.length;
    return {
      total: settled.length,
      wins,
      losses,
      winRate: wins / settled.length,
      totalPnl,
      avgPnl,
    };
  }, [trades, isPaper]);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>STATS</Text>
      <View style={[styles.card, compactStats && styles.cardCompact]}>
        {stats && (
          <View
            style={[styles.statsRow, compactStats && styles.statsRowCompact]}
          >
            <View style={styles.stat}>
              <Text
                style={[
                  styles.statValue,
                  compactStats && styles.statValueCompact,
                ]}
              >
                {(stats.winRate * 100).toFixed(1)}%
              </Text>
              <Text
                style={[
                  styles.statLabel,
                  compactStats && styles.statLabelCompact,
                ]}
              >
                Win Rate
              </Text>
            </View>
            <View style={styles.stat}>
              <Text
                style={[
                  styles.statValue,
                  compactStats && styles.statValueCompact,
                ]}
              >
                {stats.wins}W / {stats.losses}L
              </Text>
              <Text
                style={[
                  styles.statLabel,
                  compactStats && styles.statLabelCompact,
                ]}
              >
                {stats.total} Settled
              </Text>
            </View>
            <View style={styles.stat}>
              <Text
                style={[
                  styles.statValue,
                  compactStats && styles.statValueCompact,
                  { color: stats.totalPnl >= 0 ? theme.success : theme.error },
                ]}
              >
                {stats.totalPnl >= 0 ? "+" : ""}${stats.totalPnl.toFixed(2)}
              </Text>
              <Text
                style={[
                  styles.statLabel,
                  compactStats && styles.statLabelCompact,
                ]}
              >
                Total P&L
              </Text>
            </View>
            <View style={styles.stat}>
              <Text
                style={[
                  styles.statValue,
                  compactStats && styles.statValueCompact,
                  { color: stats.avgPnl >= 0 ? theme.success : theme.error },
                ]}
              >
                {stats.avgPnl >= 0 ? "+" : ""}${stats.avgPnl.toFixed(2)}
              </Text>
              <Text
                style={[
                  styles.statLabel,
                  compactStats && styles.statLabelCompact,
                ]}
              >
                Avg P&L
              </Text>
            </View>
          </View>
        )}
      </View>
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
  title: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  card: {
    backgroundColor: theme.card,
    padding: 10,
    borderRadius: theme.radiusCard,
    borderWidth: 1,
    borderColor: theme.border,
  },
  cardCompact: {
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  strategyName: {
    color: theme.textPrimary,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  description: {
    color: theme.textSubtle,
    fontSize: 11,
    marginTop: 6,
    lineHeight: 16,
    fontFamily: "monospace",
  },
  statsRow: {
    flexDirection: "row",
    paddingTop: 6,
    gap: 16,
    flexWrap: "nowrap",
    justifyContent: "space-between",
  },
  statsRowCompact: {
    gap: 2,
    paddingTop: 4,
  },
  stat: {
    flex: 1,
    alignItems: "center",
    minWidth: 0,
  },
  statValue: {
    color: theme.textPrimary,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  statValueCompact: {
    fontSize: 11,
  },
  statLabel: {
    color: theme.textSubtle,
    fontSize: 9,
    marginTop: 2,
    fontFamily: "monospace",
    textAlign: "center",
  },
  statLabelCompact: {
    fontSize: 8,
    marginTop: 1,
  },
});

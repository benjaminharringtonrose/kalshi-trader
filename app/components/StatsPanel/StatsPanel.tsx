import React, { memo, useMemo, type FC } from "react";
import { View, Text, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotStatus,
  selectFullHistoryTrades,
  selectRecentTrades,
  selectRecentTradesHydrated,
} from "../../store/selectors";
import { theme } from "../../utils/theme";
import { isPaperTradingEffective } from "../../utils/paperTrading";
import { useAnalyticsFilteredTrades } from "../../hooks/useAnalyticsFilteredTrades";
import { COMPACT_STATS_MAX_WIDTH } from "./constants";
import { styles } from "./styles";
import StatsPanelSkeleton from "./StatsPanelSkeleton";

const StatsPanel: FC = () => {
  const { width } = useWindowDimensions();

  const compactStats = width < COMPACT_STATS_MAX_WIDTH;

  const recentTrades = useSelector(selectRecentTrades);
  const fullHistoryTrades = useSelector(selectFullHistoryTrades);
  const tradesHydrated = useSelector(selectRecentTradesHydrated);
  const status = useSelector(selectBotStatus);
  const cfg = useSelector(selectBotConfig);

  const trades = useAnalyticsFilteredTrades(fullHistoryTrades ?? recentTrades);

  const isPaper = isPaperTradingEffective(status, cfg);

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

  if (!tradesHydrated) {
    return (
      <View style={styles.container}>
        <StatsPanelSkeleton />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Stats</Text>
      </View>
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
};

export default memo(StatsPanel);

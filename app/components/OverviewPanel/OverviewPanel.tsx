import React, { memo, useMemo, type FC } from "react";
import { View, Text, useWindowDimensions } from "react-native";
import { useAppSelector } from "../../store/store";
import {
  selectBotConfig,
  selectBotPersistedKalshiBalance,
  selectBotRisk,
  selectBotStatus,
  selectFullHistoryTrades,
  selectOverviewPanelReady,
  selectRecentTrades,
} from "../../store/selectors";
import { theme } from "../../utils/theme";
import { isPaperTradingEffective } from "../../utils/paperTrading";
import { useAnalyticsFilteredTrades } from "../../hooks/useAnalyticsFilteredTrades";
import GaugeBar from "./GaugeBar";
import { COMPACT_STATS_MAX_WIDTH } from "./constants";
import OverviewPanelSkeleton from "./OverviewPanelSkeleton";
import { styles } from "./styles";

const OverviewPanel: FC = () => {
  const { width } = useWindowDimensions();
  const compactStats = width < COMPACT_STATS_MAX_WIDTH;

  const risk = useAppSelector(selectBotRisk);
  const persistedKalshiBalance = useAppSelector(selectBotPersistedKalshiBalance);
  const cfg = useAppSelector(selectBotConfig);
  const status = useAppSelector(selectBotStatus);

  const recentTrades = useAppSelector(selectRecentTrades);
  const fullHistoryTrades = useAppSelector(selectFullHistoryTrades);
  const overviewReady = useAppSelector(selectOverviewPanelReady);

  const isPaper = isPaperTradingEffective(status, cfg);

  const displayKalshiBalance =
    risk?.kalshiBalance ?? (!isPaper ? persistedKalshiBalance : null);

  const trades = useAnalyticsFilteredTrades(fullHistoryTrades ?? recentTrades);

  const stats = useMemo(() => {
    const settled = trades.filter(
      (t) => t.status === "settled" && t.pnl !== null,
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
  }, [trades]);

  const netToday = useMemo(() => {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const todayEt = fmt.format(new Date());
    let sum = 0;
    for (const t of trades) {
      if (t.status !== "settled" || t.pnl == null || !t.settledAt) continue;
      if (fmt.format(new Date(t.settledAt)) !== todayEt) continue;
      sum += t.pnl;
    }
    return Math.round(sum * 100) / 100;
  }, [trades]);

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>OVERVIEW</Text>
      </View>

      {!overviewReady || !risk ? (
        <OverviewPanelSkeleton />
      ) : (
        <>
          {displayKalshiBalance != null && (
            <Text style={styles.balance}>
              Kalshi Balance: ${displayKalshiBalance.toFixed(2)}
            </Text>
          )}
          <Text
            style={[
              styles.netPnl,
              {
                color: netToday >= 0 ? theme.success : theme.error,
              },
            ]}
          >
            Net today: ${netToday.toFixed(2)}
          </Text>
          <GaugeBar
            label="Loss"
            value={risk.dailyLossUsed}
            max={risk.dailyLossLimit}
          />
          <GaugeBar
            label="Open"
            value={risk.openPositions}
            max={risk.maxOpenPositions}
          />
          <GaugeBar
            label="Capital"
            value={risk.capitalDeployed}
            max={risk.totalCapitalLimit}
          />

          <View
            style={[styles.statsCard, compactStats && styles.statsCardCompact]}
          >
            {stats && (
              <View
                style={[
                  styles.statsRow,
                  compactStats && styles.statsRowCompact,
                ]}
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
                      {
                        color:
                          stats.totalPnl >= 0 ? theme.success : theme.error,
                      },
                    ]}
                  >
                    {stats.totalPnl >= 0 ? "+" : ""}$
                    {stats.totalPnl.toFixed(2)}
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
                      {
                        color: stats.avgPnl >= 0 ? theme.success : theme.error,
                      },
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
        </>
      )}
    </View>
  );
};

export default memo(OverviewPanel);

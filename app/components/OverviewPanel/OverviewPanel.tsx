import React, { memo, useMemo, type FC } from "react";
import { View, Text, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotPersistedKalshiBalance,
  selectBotRisk,
  selectBotStatus,
  selectFullHistoryTrades,
  selectRecentTrades,
  selectRecentTradesHydrated,
} from "../../store/selectors";
import { theme } from "../../utils/theme";
import { isPaperTradingEffective } from "../../utils/paperTrading";
import { useAnalyticsFilteredTrades } from "../../hooks/useAnalyticsFilteredTrades";
import GaugeBar from "../RiskGauge/GaugeBar";
import { COMPACT_STATS_MAX_WIDTH } from "./constants";
import OverviewPanelSkeleton from "./OverviewPanelSkeleton";
import { styles } from "./styles";

const OverviewPanel: FC = () => {
  const { width } = useWindowDimensions();
  const compactStats = width < COMPACT_STATS_MAX_WIDTH;

  const risk = useSelector(selectBotRisk);
  const persistedKalshiBalance = useSelector(selectBotPersistedKalshiBalance);
  const cfg = useSelector(selectBotConfig);
  const status = useSelector(selectBotStatus);

  const recentTrades = useSelector(selectRecentTrades);
  const fullHistoryTrades = useSelector(selectFullHistoryTrades);
  const tradesHydrated = useSelector(selectRecentTradesHydrated);

  const isPaper = isPaperTradingEffective(status, cfg);

  const displayKalshiBalance =
    risk?.kalshiBalance ?? (!isPaper ? persistedKalshiBalance : null);

  const trades = useAnalyticsFilteredTrades(fullHistoryTrades ?? recentTrades);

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

  const riskReady = risk != null;
  const statsReady = tradesHydrated;

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>OVERVIEW</Text>
      </View>

      {!riskReady || !statsReady ? (
        <OverviewPanelSkeleton
          riskLoading={!riskReady}
          statsLoading={!statsReady}
        />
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
                color:
                  risk.dailyNetRealizedPnl >= 0
                    ? theme.success
                    : theme.error,
              },
            ]}
          >
            Net today: ${risk.dailyNetRealizedPnl.toFixed(2)}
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

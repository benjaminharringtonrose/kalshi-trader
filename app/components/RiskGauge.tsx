import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotPersistedKalshiBalance,
  selectBotRisk,
  selectBotStatus,
} from "../store/selectors";
import { theme } from "../lib/theme";

function GaugeBar({
  label,
  value,
  max,
}: {
  label: string;
  value: number;
  max: number;
}) {
  const pct = max > 0 ? Math.min(value / max, 1) : 0;
  const color = pct >= 0.8 ? theme.error : pct >= 0.6 ? theme.warning : theme.success;

  return (
    <View style={styles.gaugeRow}>
      <Text style={styles.gaugeLabel}>{label}</Text>
      <View style={styles.barBg}>
        <View
          style={[
            styles.barFill,
            { width: `${pct * 100}%`, backgroundColor: color },
          ]}
        />
      </View>
      <Text style={styles.gaugeValue}>
        {typeof value === "number" ? value.toFixed(0) : value}/{max}
      </Text>
    </View>
  );
}

export default function RiskGauge() {
  const risk = useSelector(selectBotRisk);
  const persistedKalshiBalance = useSelector(selectBotPersistedKalshiBalance);
  const cfg = useSelector(selectBotConfig);
  const status = useSelector(selectBotStatus);
  const isPaper =
    typeof status?.paperTradeOverride === "boolean"
      ? status.paperTradeOverride
      : (cfg?.paperTrade ?? true);
  const displayKalshiBalance =
    risk?.kalshiBalance ?? (!isPaper ? persistedKalshiBalance : null);

  if (!risk) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>RISK</Text>
        {displayKalshiBalance != null && (
          <Text style={styles.balance}>
            Kalshi Balance: ${displayKalshiBalance.toFixed(2)}
          </Text>
        )}
        <Text style={styles.placeholder}>Waiting for data...</Text>
      </View>
    );
  }

  const netColor = risk.dailyNetRealizedPnl >= 0 ? theme.success : theme.error;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>RISK</Text>
      {displayKalshiBalance != null && (
        <Text style={styles.balance}>
          Kalshi Balance: ${displayKalshiBalance.toFixed(2)}
        </Text>
      )}
      <Text style={[styles.netPnl, { color: netColor }]}>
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
  placeholder: {
    color: theme.textSubtle,
    fontSize: 12,
    fontFamily: "monospace",
  },
  balance: {
    color: theme.textPrimary,
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 4,
    fontFamily: "monospace",
  },
  netPnl: {
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 10,
    fontFamily: "monospace",
  },
  gaugeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
    gap: 8,
  },
  gaugeLabel: {
    color: theme.textMuted,
    fontSize: 11,
    width: 50,
    fontFamily: "monospace",
  },
  barBg: {
    flex: 1,
    height: 8,
    backgroundColor: theme.progressTrack,
    borderRadius: 4,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 4,
  },
  gaugeValue: {
    color: theme.textMuted,
    fontSize: 11,
    width: 60,
    textAlign: "right",
    fontFamily: "monospace",
  },
});

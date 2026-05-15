import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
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
  const color = pct >= 0.8 ? "#ef4444" : pct >= 0.6 ? "#f59e0b" : "#10b981";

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
  const risk = useSelector((s: RootState) => s.bot.risk);
  const persistedKalshiBalance = useSelector(
    (s: RootState) => s.bot.persistedKalshiBalance,
  );
  const cfg = useSelector((s: RootState) => s.bot.config);
  const status = useSelector((s: RootState) => s.bot.status);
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

  const netColor = risk.dailyNetRealizedPnl >= 0 ? "#10b981" : "#ef4444";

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
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  placeholder: {
    color: "#6b7280",
    fontSize: 12,
    fontFamily: "monospace",
  },
  balance: {
    color: "#e5e7eb",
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
    color: "#9ca3af",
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
    color: "#9ca3af",
    fontSize: 11,
    width: 60,
    textAlign: "right",
    fontFamily: "monospace",
  },
});

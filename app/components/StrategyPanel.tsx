import React from "react";
import { View, Text, Pressable, Switch, StyleSheet } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { useSendCommandMutation } from "../store/commandsApi";

const STRATEGY_META: Record<string, { name: string; description: string }> = {
  momentum: {
    name: "Momentum",
    description: "Open book favorite per market until filled; exits manage risk",
  },
};

export default function StrategyPanel() {
  const status = useSelector((s: RootState) => s.bot.status);
  const [sendCommand] = useSendCommandMutation();
  const enabledStrategies = status?.enabledStrategies ?? ["momentum"];

  const strategies = Object.entries(STRATEGY_META).map(([id, meta]) => ({
    id,
    ...meta,
    enabled: enabledStrategies.includes(id),
  }));

  return (
    <View style={styles.container}>
      <Text style={styles.title}>STRATEGIES</Text>
      {strategies.map((s) => (
        <View key={s.id} style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.strategyName}>{s.name}</Text>
            <Switch
              value={s.enabled}
              onValueChange={() => {
                void sendCommand({ command: "toggle_strategy", strategyId: s.id });
              }}
              trackColor={{ false: "#374151", true: "#1e40af" }}
              thumbColor={s.enabled ? "#3b82f6" : "#6b7280"}
            />
          </View>
          <Text style={styles.description}>{s.description}</Text>
        </View>
      ))}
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
  title: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  card: {
    backgroundColor: "#1f2937",
    padding: 10,
    borderRadius: 6,
    marginBottom: 6,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  strategyName: {
    color: "#e5e7eb",
    fontSize: 13,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  description: {
    color: "#6b7280",
    fontSize: 11,
    marginTop: 4,
    fontFamily: "monospace",
  },
});

import React from "react";
import { View, Text, StyleSheet } from "react-native";

export default function StrategyPanel() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>STRATEGY</Text>
      <View style={styles.card}>
        <Text style={styles.strategyName}>Custom</Text>
        <Text style={styles.description}>
          Single tunable playbook: directional entries from the book on short-dated crypto
          markets, with automated exits and risk limits. Adjust thresholds via Cloud Function
          env (e.g. MIN_EDGE_PCT, MOMENTUM_*, EXIT_*).
        </Text>
      </View>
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
    marginTop: 6,
    lineHeight: 16,
    fontFamily: "monospace",
  },
});

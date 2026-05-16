import React from "react";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { theme } from "../lib/theme";

const SEVERITY_COLOR: Record<string, string> = {
  info: theme.info,
  warning: theme.warning,
  error: theme.error,
  success: theme.success,
};

export default function AlertFeed() {
  const alerts = useSelector((s: RootState) => s.alerts.alerts);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>ALERTS ({alerts.length})</Text>
      <ScrollView style={styles.scrollArea}>
        {alerts.slice(0, 50).map((a) => (
          <View key={a.id} style={styles.alertRow}>
            <View
              style={[
                styles.dot,
                { backgroundColor: SEVERITY_COLOR[a.severity] ?? theme.textSubtle },
              ]}
            />
            <Text style={styles.timestamp}>
              {new Date(a.timestamp).toLocaleTimeString()}
            </Text>
            <Text style={styles.message} numberOfLines={3}>
              {a.message}
            </Text>
          </View>
        ))}
        {alerts.length === 0 && (
          <Text style={styles.empty}>No alerts</Text>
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
    maxHeight: 320,
  },
  title: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  scrollArea: {
    maxHeight: 260,
  },
  alertRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 3,
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 4,
  },
  timestamp: {
    color: theme.textSubtle,
    fontSize: 10,
    fontFamily: "monospace",
    minWidth: 65,
  },
  message: {
    color: theme.textSecondary,
    fontSize: 11,
    flex: 1,
    fontFamily: "monospace",
  },
  empty: {
    color: theme.textSubtle,
    fontSize: 11,
    fontFamily: "monospace",
  },
});

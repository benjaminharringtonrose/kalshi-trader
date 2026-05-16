import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

interface StatusBadgeProps {
  status: "open" | "settled" | "failed" | "partial" | "pending" | "other";
}

const STATUS_COLORS = {
  open: theme.info,
  settled: theme.success,
  failed: theme.error,
  partial: theme.purple,
  pending: theme.warning,
  other: theme.warning,
};

const StatusBadge: FC<StatusBadgeProps> = ({ status }) => {
  const color = STATUS_COLORS[status];
  return (
    <View style={[styles.statusBadge, { backgroundColor: color + "20" }]}>
      <Text style={[styles.statusText, { color }]}>{status.toUpperCase()}</Text>
    </View>
  );
};

export default memo(StatusBadge);

const styles = StyleSheet.create({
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
});

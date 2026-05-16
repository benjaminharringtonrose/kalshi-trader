import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { theme } from "../lib/theme";

export enum Status {
  Open = "open",
  Settled = "settled",
  Failed = "failed",
  Pending = "pending",
  Other = "other",
}

interface StatusBadgeProps {
  status: Status;
}

const STATUS_COLORS = {
  [Status.Open]: theme.info,
  [Status.Settled]: theme.success,
  [Status.Failed]: theme.error,
  [Status.Pending]: theme.purple,
  [Status.Other]: theme.warning,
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

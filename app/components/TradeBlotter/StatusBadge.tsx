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
} as const;

const StatusBadge: FC<StatusBadgeProps> = ({ status }) => {
  const color = STATUS_COLORS[status];
  return (
    <View
      style={[
        styles.chip,
        {
          borderColor: `${color}55`,
          backgroundColor: `${color}20`,
        },
      ]}
    >
      <Text
        style={[styles.chipLabel, { color }]}
        numberOfLines={1}
      >
        {status.toUpperCase()}
      </Text>
    </View>
  );
};

export default memo(StatusBadge);

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    alignSelf: "flex-start",
  },
  chipLabel: {
    fontSize: 9,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 0.6,
    flexShrink: 0,
  },
});

import React, { memo } from "react";
import { View, Text } from "react-native";
import { fmtMoney } from "./formatting";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";

interface MetricRowProps {
  label: string;
  value: string | number;
  compact?: boolean;
}

interface MetricPnlRowProps {
  label: string;
  amount: number;
  compact?: boolean;
}

export const MetricRow = memo(function MetricRow({
  label,
  value,
  compact,
}: MetricRowProps) {
  return (
    <View style={[styles.metricRow, compact && styles.metricRowCompact]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
});

export const MetricPnlRow = memo(function MetricPnlRow({
  label,
  amount,
  compact,
}: MetricPnlRowProps) {
  return (
    <View style={[styles.metricRow, compact && styles.metricRowCompact]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, pnlColorStyle(amount)]}>
        {fmtMoney(amount)}
      </Text>
    </View>
  );
});

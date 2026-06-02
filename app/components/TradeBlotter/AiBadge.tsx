import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

export type TradeBlotterAiOutcome = "win" | "loss" | "na";

interface AiBadgeProps {
  outcome: TradeBlotterAiOutcome;
}

const OUTCOME_COPY: Record<
  TradeBlotterAiOutcome,
  { label: string; color: string }
> = {
  win: { label: "WIN", color: theme.success },
  loss: { label: "LOSS", color: theme.error },
  na: { label: "N/A", color: theme.textSubtle },
};

const AiBadge: FC<AiBadgeProps> = ({ outcome }) => {
  const { label, color } = OUTCOME_COPY[outcome];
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
      <Text style={[styles.chipLabel, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

export default memo(AiBadge);

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    alignSelf: "flex-end",
  },
  chipLabel: {
    fontSize: 9,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 0.6,
    flexShrink: 0,
  },
});

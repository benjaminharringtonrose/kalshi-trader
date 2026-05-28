import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

/** Distinct badge colors per traded symbol (readable on dark panels). */
const SYMBOL_COLORS: Record<string, string> = {
  BTC: "#f7931a",
  ETH: "#818cf8",
  SOL: "#14f195",
  XRP: "#38bdf8",
  DOGE: "#eab308",
  BNB: "#f3ba2f",
  HYPE: "#22d3ee",
};

export function symbolBadgeColor(symbol: string): string {
  return SYMBOL_COLORS[symbol.toUpperCase()] ?? theme.textSlate400;
}

interface SymbolBadgeProps {
  symbol: string;
}

const SymbolBadge: FC<SymbolBadgeProps> = ({ symbol }) => {
  const color = symbolBadgeColor(symbol);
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
        {symbol.toUpperCase()}
      </Text>
    </View>
  );
};

export default memo(SymbolBadge);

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

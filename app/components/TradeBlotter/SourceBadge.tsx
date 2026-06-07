import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

interface SourceBadgeProps {
  source: "bot" | "ext";
}

const SOURCE_COLORS = {
  bot: theme.info,
  ext: theme.warning,
} as const;

const SourceBadge: FC<SourceBadgeProps> = ({ source }) => {
  const color = SOURCE_COLORS[source];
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
        {source.toUpperCase()}
      </Text>
    </View>
  );
};

export default memo(SourceBadge);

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

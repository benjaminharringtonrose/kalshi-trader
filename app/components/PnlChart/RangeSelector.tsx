import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import { theme } from "../../utils/theme";
import { TIME_RANGES } from "./constants";
import type { TimeRange } from "./types";

interface RangeSelectorProps {
  selectedRange: TimeRange;
  onSelect: (range: TimeRange) => void;
}

const RangeSelector: FC<RangeSelectorProps> = ({ selectedRange, onSelect }) => (
  <View style={styles.rangeRow}>
    {TIME_RANGES.map((r) => (
      <HapticPressable
        key={r.key}
        onPress={() => onSelect(r.key)}
        style={[
          styles.rangeBtn,
          selectedRange === r.key && styles.rangeBtnActive,
        ]}
      >
        <Text
          style={[
            styles.rangeBtnText,
            selectedRange === r.key && styles.rangeBtnTextActive,
          ]}
        >
          {r.label}
        </Text>
      </HapticPressable>
    ))}
  </View>
);

const styles = StyleSheet.create({
  rangeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  rangeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: theme.borderStrong,
    backgroundColor: theme.accentMutedBgAlt,
  },
  rangeBtnActive: {
    backgroundColor: theme.accentMutedBgAlt,
    borderColor: theme.accentBorderStrong,
  },
  rangeBtnText: {
    color: theme.textSubtle,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  rangeBtnTextActive: {
    color: theme.accent,
  },
});

export default memo(RangeSelector);

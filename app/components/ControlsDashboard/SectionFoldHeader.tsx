import React, { FC, memo } from "react";
import { Text, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import HapticPressable from "../HapticPressable/HapticPressable";
import { theme } from "../../utils/theme";
import { C_ACCENT_DIM } from "./constants";

interface SectionFoldHeaderProps {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  nested?: boolean;
}

const SectionFoldHeader: FC<SectionFoldHeaderProps> = ({
  title,
  expanded,
  onToggle,
  nested,
}) => {
  return (
    <HapticPressable
      style={[
        styles.sectionFoldHeader,
        expanded && styles.sectionFoldHeaderExpanded,
        nested && styles.sectionFoldHeaderNested,
      ]}
      onPress={onToggle}
    >
      <Ionicons
        name={expanded ? "chevron-down" : "chevron-forward"}
        size={nested ? 12 : 14}
        color={nested ? theme.textSlate500 : C_ACCENT_DIM}
      />
      <Text
        style={[
          styles.sectionFoldTitle,
          nested && styles.sectionFoldTitleNested,
        ]}
      >
        {title}
      </Text>
    </HapticPressable>
  );
};

export default memo(SectionFoldHeader);

const styles = StyleSheet.create({
  sectionFoldHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
    marginBottom: 0,
  },
  sectionFoldHeaderNested: {
    paddingVertical: 2,
    gap: 6,
  },
  sectionFoldHeaderExpanded: {},
  sectionFoldTitle: {
    color: theme.textSlate300,
    fontSize: 11,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 1,
  },
  sectionFoldTitleNested: {
    fontSize: 10,
    fontWeight: "700",
    color: theme.textSlate400,
  },
});

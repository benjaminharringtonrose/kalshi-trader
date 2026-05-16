import React, { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { theme } from "../../utils/theme";
import HapticPressable from "../HapticPressable/HapticPressable";

/**
 * Analytics-style card with a tappable header; body hidden until expanded.
 * Default is collapsed.
 */
export default function CollapsibleSection({
  title,
  children,
  defaultExpanded = false,
  headerRight,
}: {
  title: string;
  children: React.ReactNode;
  /** When true, section starts open (default: collapsed). */
  defaultExpanded?: boolean;
  /** Optional control(s) on the right side of the header row (does not toggle expand). */
  headerRight?: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <HapticPressable
          onPress={() => setExpanded((e) => !e)}
          style={styles.headerTap}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${title}, ${expanded ? "expanded" : "collapsed"}. Tap to toggle.`}
        >
          <Ionicons
            name={expanded ? "chevron-down" : "chevron-forward"}
            size={16}
            color={theme.textMuted}
          />
          <Text style={styles.sectionTitle} numberOfLines={1}>
            {title}
          </Text>
        </HapticPressable>
        {headerRight ? (
          <View style={styles.headerRight}>{headerRight}</View>
        ) : null}
      </View>
      {expanded ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.panel,
    padding: 12,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.border,
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 0,
  },
  headerTap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerRight: {
    flexShrink: 0,
  },
  body: {
    marginTop: 8,
  },
  sectionTitle: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1,
    flex: 1,
    minWidth: 0,
  },
});

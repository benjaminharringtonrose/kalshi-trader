import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import HapticPressable from "../HapticPressable/HapticPressable";
import { useControlsForm } from "../../context/ControlsFormContext";
import { DASHBOARD_SCOPE_OPTIONS } from "../../hooks/useControlsDashboard";
import { theme } from "../../utils/theme";
import {
  C_ACCENT,
  C_ACCENT_MUTED,
  C_BORDER_STRONG,
  C_SURFACE_ELEVATED,
} from "../ControlsDashboard/constants";

const RuntimeScopeCard: FC = () => {
  const {
    editingScope,
    isGlobalScope,
    locked,
    handleLockPress,
    openScopeSheet,
  } = useControlsForm();

  const scopeLabel =
    DASHBOARD_SCOPE_OPTIONS.find((o) => o.scope === editingScope)?.label ??
    "GLOBAL";
  const subtitle = isGlobalScope
    ? "Active across all markets"
    : `Overrides for ${editingScope}`;

  return (
    <View style={styles.card}>
      <HapticPressable
        style={styles.mainPress}
        onPress={openScopeSheet}
        accessibilityRole="button"
        accessibilityLabel="Change runtime scope"
      >
        <LinearGradient
          colors={["rgba(99, 102, 241, 0.35)", "rgba(129, 140, 248, 0.15)"]}
          style={styles.iconCircle}
        >
          <Ionicons name="globe-outline" size={22} color={C_ACCENT} />
        </LinearGradient>
        <View style={styles.textCol}>
          <Text style={styles.kicker}>RUNTIME</Text>
          <Text style={styles.title}>{scopeLabel}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={theme.textSlate500} />
      </HapticPressable>
      <HapticPressable
        style={[styles.lockPill, !locked && styles.lockPillUnlocked]}
        onPress={handleLockPress}
        accessibilityRole="button"
        accessibilityLabel={locked ? "Unlock controls" : "Lock controls"}
      >
        <Ionicons
          name={locked ? "lock-closed" : "lock-open"}
          size={12}
          color={locked ? theme.textSlate400 : theme.warning}
        />
        <Text style={[styles.lockText, !locked && styles.lockTextUnlocked]}>
          {locked ? "Locked" : "Unlocked"}
        </Text>
      </HapticPressable>
    </View>
  );
};

export default memo(RuntimeScopeCard);

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    backgroundColor: C_SURFACE_ELEVATED,
    marginBottom: 20,
    overflow: "hidden",
  },
  mainPress: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    gap: 14,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.accentBorderStrong,
    backgroundColor: C_ACCENT_MUTED,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
  },
  kicker: {
    color: theme.textSlate500,
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.2,
    marginBottom: 2,
  },
  title: {
    color: theme.controlLightSurface,
    fontSize: 18,
    fontWeight: "800",
    fontFamily: "monospace",
  },
  subtitle: {
    color: theme.textSlate400,
    fontSize: 11,
    fontFamily: "monospace",
    marginTop: 4,
  },
  lockPill: {
    position: "absolute",
    top: 12,
    right: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    backgroundColor: theme.overlayHeavy,
  },
  lockPillUnlocked: {
    borderColor: theme.warning,
    backgroundColor: theme.warningMutedBg,
  },
  lockText: {
    color: theme.textSlate400,
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  lockTextUnlocked: {
    color: theme.warning,
  },
});

import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import HapticPressable from "../HapticPressable/HapticPressable";
import type { ControlAreaConfig, ControlAreaRoute } from "./controlAreas";
import { theme } from "../../utils/theme";
import { C_ACCENT, C_BORDER, C_SURFACE } from "../ControlsDashboard/constants";

type Props = {
  area: ControlAreaConfig;
  dirty?: boolean;
  onPress: (route: ControlAreaRoute) => void;
};

const ControlAreaCard: FC<Props> = ({ area, dirty, onPress }) => (
  <HapticPressable style={styles.card} onPress={() => onPress(area.route)}>
    <LinearGradient
      colors={["rgba(99, 102, 241, 0.4)", "rgba(129, 140, 248, 0.12)"]}
      style={styles.iconWrap}
    >
      <Ionicons name={area.icon} size={18} color={C_ACCENT} />
    </LinearGradient>
    <View style={styles.textCol}>
      <Text style={styles.title} numberOfLines={2}>
        {area.title}
      </Text>
      <Text style={styles.description} numberOfLines={3}>
        {area.description}
      </Text>
    </View>
    <View style={styles.trailing}>
      {dirty ? <View style={styles.dirtyDot} /> : null}
      <Ionicons name="chevron-forward" size={16} color={theme.textSlate500} />
    </View>
  </HapticPressable>
);

export default memo(ControlAreaCard);

const styles = StyleSheet.create({
  card: {
    width: "48%",
    minHeight: 148,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C_BORDER,
    backgroundColor: C_SURFACE,
    padding: 12,
    marginBottom: 12,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
    borderWidth: 1,
    borderColor: theme.accentBorderStrong,
  },
  textCol: {
    flex: 1,
  },
  title: {
    color: theme.controlLightSurface,
    fontSize: 12,
    fontWeight: "800",
    fontFamily: "monospace",
    marginBottom: 6,
  },
  description: {
    color: theme.textSlate500,
    fontSize: 10,
    fontFamily: "monospace",
    lineHeight: 14,
  },
  trailing: {
    position: "absolute",
    top: 12,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dirtyDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: theme.warning,
  },
});

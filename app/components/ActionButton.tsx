import React from "react";
import {
  Pressable,
  Text,
  StyleSheet,
  ActivityIndicator,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { hapticLight } from "../lib/haptics";

export default function ActionButton({
  label,
  iconName,
  iconSize = 16,
  accessibilityLabel,
  onPress,
  loading = false,
  disabled = false,
  style,
  textStyle,
}: {
  /** Text label (default control). Omit when using `iconName`. */
  label?: string;
  /** When set, shows this Material icon instead of `label`. */
  iconName?: keyof typeof MaterialIcons.glyphMap;
  iconSize?: number;
  /** Use when `iconName` is set (and for clearer a11y on icon-only controls). */
  accessibilityLabel?: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Override label typography (defaults: blue monospace on navy). */
  textStyle?: StyleProp<TextStyle>;
}) {
  const inactive = disabled || loading;
  const a11yLabel = accessibilityLabel ?? label ?? "Action";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      style={[
        styles.btn,
        iconName && !label && styles.btnIconOnly,
        inactive && styles.btnInactive,
        style,
      ]}
      onPress={() => {
        hapticLight();
        onPress();
      }}
      disabled={inactive}
    >
      {loading ? (
        <ActivityIndicator size={iconName ? "small" : 16} color="#60a5fa" />
      ) : iconName ? (
        <MaterialIcons name={iconName} size={iconSize} color="#60a5fa" />
      ) : (
        <Text style={[styles.btnText, textStyle]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    backgroundColor: "#1e3a5f",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    minWidth: 100,
    alignItems: "center",
    justifyContent: "center",
  },
  btnIconOnly: {
    minWidth: 16,
  },
  btnInactive: {
    opacity: 0.5,
  },
  btnText: {
    color: "#60a5fa",
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
});

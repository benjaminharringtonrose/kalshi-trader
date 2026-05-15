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
import { theme } from "../lib/theme";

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
        <ActivityIndicator
          size={iconName ? "small" : 16}
          color={theme.accentBright}
        />
      ) : iconName ? (
        <MaterialIcons
          name={iconName}
          size={iconSize}
          color={theme.accentBright}
        />
      ) : (
        <Text style={[styles.btnText, textStyle]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    backgroundColor: theme.accentMutedBg,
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
    color: theme.accentBright,
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
});

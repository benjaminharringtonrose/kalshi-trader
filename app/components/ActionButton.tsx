import React from "react";
import {
  Pressable,
  Text,
  StyleSheet,
  ActivityIndicator,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { hapticLight } from "../lib/haptics";

export default function ActionButton({
  label,
  onPress,
  loading = false,
  disabled = false,
  style,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const inactive = disabled || loading;
  return (
    <Pressable
      style={[styles.btn, inactive && styles.btnInactive, style]}
      onPress={() => {
        hapticLight();
        onPress();
      }}
      disabled={inactive}
    >
      {loading ? (
        <ActivityIndicator size="small" color="#60a5fa" />
      ) : (
        <Text style={styles.btnText}>{label}</Text>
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

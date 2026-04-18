import React from "react";
import { Platform, StyleSheet, View } from "react-native";
import { BlurView } from "expo-blur";

/**
 * Glass-style tab bar background. Web uses a solid translucent panel (blur is limited on RN Web).
 */
export default function TabBarBlurBackground() {
  if (Platform.OS === "web") {
    return (
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: "rgba(15, 23, 42, 0.88)",
            borderRadius: 28,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: "rgba(255, 255, 255, 0.08)",
          },
        ]}
      />
    );
  }

  return (
    <BlurView
      intensity={Platform.OS === "ios" ? 72 : 48}
      tint="dark"
      style={[
        StyleSheet.absoluteFill,
        {
          borderRadius: 28,
          overflow: "hidden",
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: "rgba(255, 255, 255, 0.1)",
        },
      ]}
    />
  );
}

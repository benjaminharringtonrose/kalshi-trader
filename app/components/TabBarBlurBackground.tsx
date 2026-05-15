import React from "react";
import { Platform, StyleSheet, View } from "react-native";
import { BlurView } from "expo-blur";
import { theme } from "../lib/theme";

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
            backgroundColor: theme.tabBarWeb,
            borderRadius: 28,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.borderDivider,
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
          borderRadius: 999,
          overflow: "hidden",
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: "rgba(255, 255, 255, 0.1)",
          marginHorizontal: 10,
        },
      ]}
    />
  );
}

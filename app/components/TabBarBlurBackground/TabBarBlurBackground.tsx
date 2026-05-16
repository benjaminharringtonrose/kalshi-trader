import React, { memo, type FC } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { BlurView } from "expo-blur";
import { theme } from "../../utils/theme";
import {
  TAB_BAR_BLUR_INTENSITY_ANDROID,
  TAB_BAR_BLUR_INTENSITY_IOS,
  TAB_BAR_NATIVE_MARGIN_HORIZONTAL,
  TAB_BAR_WEB_BORDER_RADIUS,
} from "./constants";

/**
 * Glass-style tab bar background. Web uses a solid translucent panel (blur is limited on RN Web).
 */
const TabBarBlurBackground: FC = () => {
  if (Platform.OS === "web") {
    return (
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: theme.tabBarWeb,
            borderRadius: TAB_BAR_WEB_BORDER_RADIUS,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.borderDivider,
          },
        ]}
      />
    );
  }

  return (
    <BlurView
      intensity={
        Platform.OS === "ios"
          ? TAB_BAR_BLUR_INTENSITY_IOS
          : TAB_BAR_BLUR_INTENSITY_ANDROID
      }
      tint="dark"
      style={[
        StyleSheet.absoluteFill,
        {
          borderRadius: 999,
          overflow: "hidden",
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.borderStrong,
          marginHorizontal: TAB_BAR_NATIVE_MARGIN_HORIZONTAL,
        },
      ]}
    />
  );
};

export default memo(TabBarBlurBackground);

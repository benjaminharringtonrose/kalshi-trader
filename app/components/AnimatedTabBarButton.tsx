import React, { useRef } from "react";
import { Animated, Platform } from "react-native";
import { PlatformPressable } from "@react-navigation/elements";
import type { BottomTabBarButtonProps } from "@react-navigation/bottom-tabs";
import { hapticSelection } from "../lib/haptics";

/**
 * Tab bar press target with a light spring scale — matches modern app bar affordances.
 */
export default function AnimatedTabBarButton({
  children,
  style,
  onPress,
  onPressIn,
  onPressOut,
  ...rest
}: BottomTabBarButtonProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const compactChrome = Platform.OS !== "web";

  return (
    <PlatformPressable
      {...rest}
      onPress={(e) => {
        hapticSelection();
        onPress?.(e);
      }}
      style={style}
      onPressIn={(e) => {
        onPressIn?.(e);
        Animated.spring(scale, {
          toValue: 0.92,
          useNativeDriver: true,
          speed: 55,
          bounciness: 5,
        }).start();
      }}
      onPressOut={(e) => {
        onPressOut?.(e);
        Animated.spring(scale, {
          toValue: 1,
          useNativeDriver: true,
          friction: 6,
          tension: 120,
        }).start();
      }}
    >
      <Animated.View
        style={{
          flex: 1,
          width: "100%",
          minHeight: compactChrome ? 42 : 48,
          alignItems: "center",
          justifyContent: "center",
          transform: [{ scale }],
        }}
      >
        {children}
      </Animated.View>
    </PlatformPressable>
  );
}

import React, { memo, useRef, type FC } from "react";
import { Animated } from "react-native";
import { PlatformPressable } from "@react-navigation/elements";
import type { BottomTabBarButtonProps } from "@react-navigation/bottom-tabs";
import { hapticSelection } from "../../utils/haptics";

/**
 * Tab bar press target with a light spring scale — matches modern app bar affordances.
 */
const AnimatedTabBarButton: FC<BottomTabBarButtonProps> = ({
  children,
  style,
  onPress,
  onPressIn,
  onPressOut,
  ...rest
}) => {
  const scale = useRef(new Animated.Value(1)).current;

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
          minHeight: 32,
          alignItems: "center",
          justifyContent: "center",
          transform: [{ scale }],
        }}
      >
        {children}
      </Animated.View>
    </PlatformPressable>
  );
};

export default memo(AnimatedTabBarButton);

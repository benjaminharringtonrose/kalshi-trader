import React, { memo, type FC, type ReactNode } from "react";
import {
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import HapticPressable from "../HapticPressable/HapticPressable";

const PRESS_SCALE = 0.97;

export type ScalePressableProps = PressableProps & {
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
};

const ScalePressable: FC<ScalePressableProps> = ({
  children,
  style,
  contentStyle,
  onPressIn,
  onPressOut,
  ...rest
}) => {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <HapticPressable
      {...rest}
      style={style}
      onPressIn={(e) => {
        scale.value = withTiming(PRESS_SCALE, { duration: 90 });
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withTiming(1, { duration: 140 });
        onPressOut?.(e);
      }}
    >
      <Animated.View style={[animatedStyle, contentStyle]}>
        {children}
      </Animated.View>
    </HapticPressable>
  );
};

export default ScalePressable;

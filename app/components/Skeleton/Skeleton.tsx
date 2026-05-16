import React, { memo, useCallback, useEffect, useState, type FC } from "react";
import {
  type LayoutChangeEvent,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { theme } from "../../utils/theme";

export type SkeletonProps = {
  style?: StyleProp<ViewStyle>;
  /** Corner radius of the placeholder (default 4). */
  borderRadius?: number;
  /** One full sweep duration in ms (default 1200). */
  durationMs?: number;
};

/** Dark base + sliding highlight; container size comes from `style` (width/height/flex). */
const Skeleton: FC<SkeletonProps> = ({
  style,
  borderRadius = 4,
  durationMs = 1200,
}) => {
  const progress = useSharedValue(0);
  const layoutWidthSv = useSharedValue(0);
  const [layoutNonce, setLayoutNonce] = useState(0);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const w = Math.round(e.nativeEvent.layout.width);
      if (w <= 0) return;
      if (layoutWidthSv.value !== w) {
        layoutWidthSv.value = w;
        setLayoutNonce((n) => n + 1);
      }
    },
    [layoutWidthSv],
  );

  useEffect(() => {
    cancelAnimation(progress);
    progress.value = 0;
    if (layoutWidthSv.value <= 0) return;
    progress.value = withRepeat(
      withSequence(
        withTiming(1, {
          duration: durationMs,
          easing: Easing.linear,
        }),
        withTiming(0, { duration: 0 }),
      ),
      -1,
      false,
    );
    return () => cancelAnimation(progress);
  }, [layoutNonce, durationMs, progress, layoutWidthSv]);

  const shineStyle = useAnimatedStyle(() => {
    const w = layoutWidthSv.value;
    if (w <= 0) {
      return { opacity: 0, transform: [{ translateX: 0 }] };
    }
    const stripeW = Math.max(w * 0.55, 48);
    const translateX = interpolate(progress.value, [0, 1], [-stripeW, w]);
    return {
      width: stripeW,
      opacity: 0.72,
      borderRadius,
      transform: [{ translateX }],
    };
  }, [borderRadius]);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.wrap, { borderRadius }, style]}
      onLayout={onLayout}
    >
      <View
        style={[StyleSheet.absoluteFill, { borderRadius, overflow: "hidden" }]}
      >
        <View style={[styles.base, { borderRadius }]} />
        <Animated.View pointerEvents="none" style={[styles.shineTrack, shineStyle]}>
          <LinearGradient
            style={StyleSheet.absoluteFill}
            colors={[
              "rgba(255,255,255,0)",
              "rgba(255,255,255,0.04)",
              "rgba(255,255,255,0)",
            ]}
            locations={[0.15, 0.5, 0.85]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
          />
        </Animated.View>
      </View>
    </View>
  );
};

export default memo(Skeleton);

const styles = StyleSheet.create({
  wrap: {
    overflow: "hidden",
    backgroundColor: theme.transparent,
  },
  base: {
    flex: 1,
    backgroundColor: theme.chartRule,
  },
  shineTrack: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
  },
});

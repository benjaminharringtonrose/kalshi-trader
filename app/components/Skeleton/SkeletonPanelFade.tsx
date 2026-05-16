import React, { memo, type FC, type ReactNode } from "react";
import type { ViewProps } from "react-native";
import Animated, { Easing, FadeIn, FadeOut } from "react-native-reanimated";

const fadeInDurationMs = 280;
const fadeOutDurationMs = 240;

const entering = FadeIn.duration(fadeInDurationMs).easing(
  Easing.out(Easing.cubic),
);
const exiting = FadeOut.duration(fadeOutDurationMs).easing(
  Easing.in(Easing.cubic),
);

export type SkeletonPanelFadeProps = Pick<
  ViewProps,
  | "style"
  | "accessibilityRole"
  | "accessibilityLabel"
  | "accessibilityState"
  | "testID"
> & {
  children: ReactNode;
  /** When true, runs layout `FadeOut` on unmount (opt-in — default off avoids swap/layout shifts). */
  enableExiting?: boolean;
};

/** Skeleton fade-in on mount; fade-out is opt-in (default off) to reduce swap quirks. */
const SkeletonPanelFade: FC<SkeletonPanelFadeProps> = ({
  children,
  style,
  accessibilityRole,
  accessibilityLabel,
  accessibilityState,
  testID,
  enableExiting = false,
}) => (
  <Animated.View
    entering={entering}
    exiting={enableExiting ? exiting : undefined}
    style={style}
    accessibilityRole={accessibilityRole}
    accessibilityLabel={accessibilityLabel}
    accessibilityState={accessibilityState}
    testID={testID}
  >
    {children}
  </Animated.View>
);

export default memo(SkeletonPanelFade);

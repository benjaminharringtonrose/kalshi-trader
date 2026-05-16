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
  /** When false, skips layout `exiting` (avoids some swap glitches vs instant opacity-only unmount). */
  enableExiting?: boolean;
};

/** Fades skeleton panels / groups in and out when they mount & unmount. */
const SkeletonPanelFade: FC<SkeletonPanelFadeProps> = ({
  children,
  style,
  accessibilityRole,
  accessibilityLabel,
  accessibilityState,
  testID,
  enableExiting = true,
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

import React from "react";
import { Pressable, type PressableProps } from "react-native";
import { hapticLight } from "../lib/haptics";

/**
 * Same as Pressable, but triggers light impact haptics when `onPress` runs
 * (including when the press is not disabled).
 */
export default function HapticPressable({
  onPress,
  ...rest
}: PressableProps) {
  return (
    <Pressable
      {...rest}
      onPress={
        onPress
          ? (e) => {
              hapticLight();
              onPress(e);
            }
          : undefined
      }
    />
  );
}

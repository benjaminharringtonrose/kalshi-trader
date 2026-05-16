import React, { memo, type FC } from "react";
import { Pressable, type PressableProps } from "react-native";
import { hapticLight } from "../../utils/haptics";

/**
 * Same as Pressable, but triggers light impact haptics when `onPress` runs
 * (including when the press is not disabled).
 */
const HapticPressable: FC<PressableProps> = ({ onPress, ...rest }) => {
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
};

export default memo(HapticPressable);

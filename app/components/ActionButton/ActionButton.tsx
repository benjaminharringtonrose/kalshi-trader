import React, { memo, useEffect, type FC } from "react";
import {
  Pressable,
  Text,
  ActivityIndicator,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { hapticLight } from "../../utils/haptics";
import { theme } from "../../utils/theme";
import { styles } from "./styles";

const REFRESH_SPIN_MS = 900;

export type ActionButtonProps = {
  /** Text label (default control). Omit when using `iconName`. */
  label?: string;
  /** When set, shows this Material icon instead of `label`. */
  iconName?: keyof typeof MaterialIcons.glyphMap;
  iconSize?: number;
  /** Use when `iconName` is set (and for clearer a11y on icon-only controls). */
  accessibilityLabel?: string;
  onPress: () => void;
  loading?: boolean;
  /** When `loading` and `iconName` are set, spin the icon (default clockwise). */
  loadingSpinDirection?: "clockwise" | "counterclockwise";
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Override label typography (defaults: blue monospace on navy). */
  textStyle?: StyleProp<TextStyle>;
};

const ActionButtonComponent: FC<ActionButtonProps> = ({
  label,
  iconName,
  iconSize = 16,
  accessibilityLabel,
  onPress,
  loading = false,
  loadingSpinDirection = "clockwise",
  disabled = false,
  style,
  textStyle,
}) => {
  const inactive = disabled || loading;
  const a11yLabel = accessibilityLabel ?? label ?? "Action";
  const spin = useSharedValue(0);

  useEffect(() => {
    if (loading && iconName) {
      spin.value = 0;
      const degrees = loadingSpinDirection === "counterclockwise" ? -360 : 360;
      spin.value = withRepeat(
        withTiming(degrees, {
          duration: REFRESH_SPIN_MS,
          easing: Easing.linear,
        }),
        -1,
        false,
      );
      return () => {
        cancelAnimation(spin);
        spin.value = 0;
      };
    }
    cancelAnimation(spin);
    spin.value = 0;
  }, [iconName, loading, loadingSpinDirection, spin]);

  const iconSpinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      style={[
        styles.btn,
        iconName && !label && styles.btnIconOnly,
        inactive && styles.btnInactive,
        style,
      ]}
      onPress={() => {
        hapticLight();
        onPress();
      }}
      disabled={inactive}
    >
      {loading && iconName ? (
        <Animated.View style={iconSpinStyle}>
          <MaterialIcons name={iconName} size={iconSize} color={theme.accent} />
        </Animated.View>
      ) : loading ? (
        <ActivityIndicator size={16} color={theme.accent} />
      ) : iconName && label ? (
        <View style={styles.iconLabelRow}>
          <MaterialIcons name={iconName} size={iconSize} color={theme.accent} />
          <Text style={[styles.btnText, textStyle]}>{label}</Text>
        </View>
      ) : iconName ? (
        <MaterialIcons name={iconName} size={iconSize} color={theme.accent} />
      ) : (
        <Text style={[styles.btnText, textStyle]}>{label}</Text>
      )}
    </Pressable>
  );
};

export default memo(ActionButtonComponent);

import React, { memo, useEffect, useLayoutEffect, useRef } from "react";
import { View, Text, type StyleProp, type TextStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { DIGIT_STRIP, MAX_DURATION_MS, MIN_DURATION_MS } from "./constants";
import { resolveStripIndex, stripIndexForDigit } from "./utils";
import { styles } from "./styles";

type DigitRollProps = {
  digit: number;
  rowHeight: number;
  durationRef: React.MutableRefObject<number>;
  textStyle?: StyleProp<TextStyle>;
};

const DigitRoll = memo(function DigitRoll({
  digit,
  rowHeight,
  durationRef,
  textStyle,
}: DigitRollProps) {
  const translateY = useSharedValue(-stripIndexForDigit(digit) * rowHeight);
  const lastDigitRef = useRef(digit);

  useLayoutEffect(() => {
    translateY.value = -stripIndexForDigit(digit) * rowHeight;
    lastDigitRef.current = digit;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount snap only
  }, []);

  useEffect(() => {
    if (lastDigitRef.current === digit) {
      return;
    }

    const fromDigit = lastDigitRef.current;
    const currentIdx = Math.round(-translateY.value / rowHeight);
    const rollUp = digit >= fromDigit;
    const toIdx = resolveStripIndex(currentIdx, digit, rollUp);
    const targetY = -toIdx * rowHeight;
    lastDigitRef.current = digit;

    const duration = Math.max(
      MIN_DURATION_MS,
      Math.min(MAX_DURATION_MS, durationRef.current ?? MIN_DURATION_MS),
    );

    translateY.value = withTiming(targetY, {
      duration,
      easing: Easing.out(Easing.cubic),
    });
  }, [digit, rowHeight, translateY, durationRef]);

  const stripStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <View style={[styles.slot, { height: rowHeight }]}>
      <Animated.View style={stripStyle}>
        {DIGIT_STRIP.map((d, idx) => (
          <Text
            key={idx}
            style={[styles.digitText, { lineHeight: rowHeight }, textStyle]}
          >
            {d}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
});

export default DigitRoll;

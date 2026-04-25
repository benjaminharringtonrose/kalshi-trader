import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

type RollDirection = "auto" | "up" | "down";

const DIGIT_STRIP = Array.from({ length: 30 }, (_, i) => String(i % 10));

function isDigit(char: string): boolean {
  return /^[0-9]$/.test(char);
}

function coerceStringValue(value: number | string): string {
  if (typeof value === "number")
    return Number.isFinite(value) ? String(value) : "--";
  return value;
}

function alignStrings(
  prev: string,
  next: string,
): { prevChars: string[]; nextChars: string[] } {
  const maxLen = Math.max(prev.length, next.length);
  return {
    prevChars: prev.padStart(maxLen, " ").split(""),
    nextChars: next.padStart(maxLen, " ").split(""),
  };
}

function toDirection(
  direction: RollDirection,
  prevNumeric: number | null,
  nextNumeric: number | null,
): "up" | "down" {
  if (direction !== "auto") return direction;
  if (prevNumeric === null || nextNumeric === null) return "up";
  return nextNumeric >= prevNumeric ? "up" : "down";
}

function parseFiniteNumber(value: string): number | null {
  const n = Number(value.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function DigitRoll({
  from,
  to,
  rowHeight,
  duration,
  rollDirection,
  textStyle,
}: {
  from: number;
  to: number;
  rowHeight: number;
  duration: number;
  rollDirection: "up" | "down";
  textStyle?: StyleProp<TextStyle>;
}) {
  const fromIdx = from + 10;
  const toIdx = useMemo(() => {
    const baseTo = to + 10;
    if (rollDirection === "up") {
      return baseTo <= fromIdx ? baseTo + 10 : baseTo;
    }
    return baseTo >= fromIdx ? baseTo - 10 : baseTo;
  }, [fromIdx, to, rollDirection]);
  const translateY = useSharedValue(-fromIdx * rowHeight);

  useEffect(() => {
    translateY.value = -fromIdx * rowHeight;
    translateY.value = withTiming(-toIdx * rowHeight, {
      duration,
      easing: Easing.out(Easing.cubic),
    });
  }, [duration, fromIdx, rowHeight, toIdx, translateY]);

  const stripStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <View style={[styles.slot, { height: rowHeight }]}>
      <Animated.View style={stripStyle}>
        {DIGIT_STRIP.map((digit, idx) => (
          <Text
            key={`${digit}-${idx}`}
            style={[styles.digitText, { lineHeight: rowHeight }, textStyle]}
          >
            {digit}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
}

export default function RollingNumber({
  value,
  direction = "auto",
  rowHeight = 24,
  durationMs = 260,
  fadeSize = 10,
  fadeInset = 4,
  fadeColor = "#111827",
  style,
  textStyle,
}: {
  value: number | string;
  direction?: RollDirection;
  rowHeight?: number;
  durationMs?: number;
  fadeSize?: number;
  /** Extra top/bottom space so fade masks don't clip resting glyphs. */
  fadeInset?: number;
  fadeColor?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const nextValue = coerceStringValue(value);
  const [showFadeMask, setShowFadeMask] = useState(false);
  const fadeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevValueRef = useRef(nextValue);
  const prevNumericRef = useRef<number | null>(parseFiniteNumber(nextValue));
  const prevValue = prevValueRef.current;
  const nextNumeric = parseFiniteNumber(nextValue);
  const rollDirection = toDirection(
    direction,
    prevNumericRef.current,
    nextNumeric,
  );
  const { prevChars, nextChars } = alignStrings(prevValue, nextValue);

  useEffect(() => {
    if (nextValue !== prevValue) {
      setShowFadeMask(true);
      if (fadeTimeoutRef.current) clearTimeout(fadeTimeoutRef.current);
      fadeTimeoutRef.current = setTimeout(() => {
        setShowFadeMask(false);
        fadeTimeoutRef.current = null;
      }, Math.max(120, durationMs + 40));
    }
    prevValueRef.current = nextValue;
    prevNumericRef.current = nextNumeric;
  }, [durationMs, nextNumeric, nextValue, prevValue]);

  useEffect(
    () => () => {
      if (fadeTimeoutRef.current) clearTimeout(fadeTimeoutRef.current);
    },
    [],
  );

  return (
    <View style={[styles.container, { paddingVertical: fadeInset }, style]}>
      <View style={styles.row}>
        {nextChars.map((nextChar, idx) => {
          const prevChar = prevChars[idx] ?? " ";
          if (!isDigit(nextChar)) {
            return (
              <Text
                key={`static-${idx}-${nextChar}`}
                style={[styles.digitText, { lineHeight: rowHeight }, textStyle]}
              >
                {nextChar}
              </Text>
            );
          }
          const fromDigit = isDigit(prevChar)
            ? Number(prevChar)
            : Number(nextChar);
          return (
            <DigitRoll
              key={`digit-${idx}-${nextChar}`}
              from={fromDigit}
              to={Number(nextChar)}
              rowHeight={rowHeight}
              duration={durationMs}
              rollDirection={rollDirection}
              textStyle={textStyle}
            />
          );
        })}
      </View>
      {fadeSize > 0 && showFadeMask ? (
        <>
          <LinearGradient
            pointerEvents="none"
            colors={[fadeColor, "transparent"]}
            style={[
              styles.fadeMask,
              styles.fadeTop,
              { height: fadeSize, top: fadeInset },
            ]}
          />
          <LinearGradient
            pointerEvents="none"
            colors={["transparent", fadeColor]}
            style={[
              styles.fadeMask,
              styles.fadeBottom,
              { height: fadeSize, bottom: fadeInset },
            ]}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
    overflow: "hidden",
    alignSelf: "flex-start",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  slot: {
    overflow: "hidden",
    justifyContent: "flex-start",
  },
  digitText: {
    color: "#e5e7eb",
    fontSize: 20,
    fontWeight: "700",
    fontFamily: "monospace",
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  fadeMask: {
    position: "absolute",
    left: 0,
    right: 0,
  },
  fadeTop: {
    top: 0,
  },
  fadeBottom: {
    bottom: 0,
  },
});

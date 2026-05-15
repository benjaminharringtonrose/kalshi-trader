import React, {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import {
  View,
  Text,
  StyleSheet,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

type RollDirection = "auto" | "up" | "down";

/** Three 0–9 cycles so we can always roll up or down without jumping. */
const DIGIT_STRIP = Array.from({ length: 30 }, (_, i) => String(i % 10));
const MIN_DURATION_MS = 160;
const MAX_DURATION_MS = 520;
/** Tick intervals below this use a shortened (but not rushed) roll. */
const FULL_DURATION_TICK_MS = 320;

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

function parseFiniteNumber(value: string): number | null {
  const n = Number(value.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function usePrevious<T>(value: T): T | undefined {
  const ref = useRef<T | undefined>(undefined);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref.current;
}

function stripIndexForDigit(digit: number): number {
  return digit + 10;
}

function digitAtStripIndex(stripIndex: number): number {
  return ((stripIndex % 10) + 10) % 10;
}

function resolveStripIndex(
  currentIdx: number,
  targetDigit: number,
  preferUp: boolean,
): number {
  const baseTo = stripIndexForDigit(targetDigit);
  if (preferUp) {
    return baseTo <= currentIdx ? baseTo + 10 : baseTo;
  }
  return baseTo >= currentIdx ? baseTo - 10 : baseTo;
}

function preferRollUp(
  currentDigit: number,
  targetDigit: number,
  globalDirection: "up" | "down",
): boolean {
  if (targetDigit > currentDigit) return true;
  if (targetDigit < currentDigit) return false;
  return globalDirection === "up";
}

const DigitRoll = memo(function DigitRoll({
  digit,
  rowHeight,
  durationRef,
  globalDirection,
  textStyle,
}: {
  digit: number;
  rowHeight: number;
  durationRef: React.RefObject<number>;
  globalDirection: "up" | "down";
  textStyle?: StyleProp<TextStyle>;
}) {
  const translateY = useSharedValue(-stripIndexForDigit(digit) * rowHeight);
  const lastDigitRef = useRef(digit);

  useLayoutEffect(() => {
    translateY.value = -stripIndexForDigit(digit) * rowHeight;
    lastDigitRef.current = digit;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount snap only
  }, []);

  useEffect(() => {
    const currentIdx = Math.round(-translateY.value / rowHeight);
    const currentDigit = digitAtStripIndex(currentIdx);
    const rollUp = preferRollUp(currentDigit, digit, globalDirection);
    const toIdx = resolveStripIndex(currentIdx, digit, rollUp);
    const targetY = -toIdx * rowHeight;

    if (
      lastDigitRef.current === digit &&
      Math.abs(translateY.value - targetY) < 0.5
    ) {
      return;
    }
    lastDigitRef.current = digit;

    const duration = Math.max(
      MIN_DURATION_MS,
      Math.min(MAX_DURATION_MS, durationRef.current ?? MIN_DURATION_MS),
    );

    translateY.value = withTiming(targetY, {
      duration,
      easing: Easing.out(Easing.cubic),
    });
  }, [digit, rowHeight, globalDirection, translateY, durationRef]);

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

function StaticChar({
  char,
  rowHeight,
  textStyle,
}: {
  char: string;
  rowHeight: number;
  textStyle?: StyleProp<TextStyle>;
}) {
  return (
    <Text style={[styles.digitText, { lineHeight: rowHeight }, textStyle]}>
      {char}
    </Text>
  );
}

const StaticCharMemo = memo(StaticChar);

export default function RollingNumber({
  value,
  direction = "auto",
  rowHeight = 24,
  durationMs = 340,
  style,
  textStyle,
}: {
  value: number | string;
  direction?: RollDirection;
  rowHeight?: number;
  durationMs?: number;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const nextValue = coerceStringValue(value);
  const prevValue = usePrevious(nextValue);
  const prevNumeric = usePrevious(parseFiniteNumber(nextValue));
  const nextNumeric = parseFiniteNumber(nextValue);

  const globalDirection: "up" | "down" =
    direction === "auto"
      ? prevNumeric == null ||
        nextNumeric == null ||
        (prevNumeric != null &&
          nextNumeric != null &&
          nextNumeric >= prevNumeric)
        ? "up"
        : "down"
      : direction;

  const { nextChars } = alignStrings(prevValue ?? nextValue, nextValue);

  const durationRef = useRef(
    Math.max(MIN_DURATION_MS, Math.min(MAX_DURATION_MS, durationMs)),
  );
  const timingRef = useRef({ lastMs: Date.now() });

  if (prevValue !== nextValue) {
    const now = Date.now();
    const elapsed = Math.max(1, now - timingRef.current.lastMs);
    timingRef.current.lastMs = now;
    const base = Math.max(
      MIN_DURATION_MS,
      Math.min(MAX_DURATION_MS, durationMs),
    );
    const tickRatio = Math.min(1, elapsed / FULL_DURATION_TICK_MS);
    durationRef.current = Math.max(
      MIN_DURATION_MS,
      Math.round(base * (0.58 + 0.42 * tickRatio)),
    );
  }

  return (
    <View style={[styles.container, style]}>
      <View style={styles.row}>
        {nextChars.map((nextChar, idx) => {
          if (!isDigit(nextChar)) {
            return (
              <StaticCharMemo
                key={`static-${idx}`}
                char={nextChar}
                rowHeight={rowHeight}
                textStyle={textStyle}
              />
            );
          }

          return (
            <DigitRoll
              key={`digit-${idx}`}
              digit={Number(nextChar)}
              rowHeight={rowHeight}
              durationRef={durationRef}
              globalDirection={globalDirection}
              textStyle={textStyle}
            />
          );
        })}
      </View>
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
});

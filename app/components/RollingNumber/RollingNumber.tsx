import React, { memo, useRef, type FC } from "react";
import { View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import DigitRoll from "./DigitRoll";
import StaticChar from "./StaticChar";
import { MAX_DURATION_MS, MIN_DURATION_MS } from "./constants";
import {
  alignStrings,
  coerceStringValue,
  isDigit,
  syncDurationAfterTick,
} from "./utils";
import { usePrevious } from "./usePrevious";
import { styles } from "./styles";

export type RollingNumberProps = {
  value: number | string;
  rowHeight?: number;
  durationMs?: number;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

const RollingNumberComponent: FC<RollingNumberProps> = ({
  value,
  rowHeight = 24,
  durationMs = 340,
  style,
  textStyle,
}) => {
  const nextValue = coerceStringValue(value);
  const prevValue = usePrevious(nextValue);
  const { nextChars } = alignStrings(prevValue ?? nextValue, nextValue);

  const durationRef = useRef(
    Math.max(MIN_DURATION_MS, Math.min(MAX_DURATION_MS, durationMs)),
  );
  const timingRef = useRef({ lastMs: Date.now() });

  syncDurationAfterTick({
    prevValue,
    nextValue,
    durationMs,
    timingRef,
    durationRef,
  });

  return (
    <View style={[styles.container, style]}>
      <View style={styles.row}>
        {nextChars.map((nextChar, idx) => {
          if (!isDigit(nextChar)) {
            return (
              <StaticChar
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
              textStyle={textStyle}
            />
          );
        })}
      </View>
    </View>
  );
};

export default memo(RollingNumberComponent);

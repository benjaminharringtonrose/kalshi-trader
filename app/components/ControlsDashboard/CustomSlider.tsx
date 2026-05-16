import React, { FC, memo, useCallback, useRef } from "react";
import {
  View,
  PanResponder,
  LayoutChangeEvent,
  Platform,
  StyleSheet,
} from "react-native";
import { clamp, snapToStep } from "./utils";
import { theme } from "../../utils/theme";

interface CustomSliderProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (v: number) => void;
  disabled?: boolean;
}

const CustomSlider: FC<CustomSliderProps> = ({
  value,
  min,
  max,
  step,
  onValueChange,
  disabled,
}) => {
  const trackWidth = useRef(0);
  const fraction = (clamp(value, min, max) - min) / (max - min);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) => {
        const x = evt.nativeEvent.locationX;
        const raw = min + (x / trackWidth.current) * (max - min);
        onValueChange(snapToStep(clamp(raw, min, max), step, min));
      },
      onPanResponderMove: (evt) => {
        const x = evt.nativeEvent.locationX;
        const raw = min + (x / trackWidth.current) * (max - min);
        onValueChange(snapToStep(clamp(raw, min, max), step, min));
      },
    }),
  ).current;

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    trackWidth.current = e.nativeEvent.layout.width;
  }, []);

  const handleWebClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
      const x = e.clientX - rect.left;
      const raw = min + (x / rect.width) * (max - min);
      onValueChange(snapToStep(clamp(raw, min, max), step, min));
    },
    [min, max, step, onValueChange],
  );

  if (Platform.OS === "web") {
    return (
      <div
        onClick={disabled ? undefined : (handleWebClick as any)}
        style={{
          height: 28,
          justifyContent: "center",
          display: "flex",
          alignItems: "center",
          cursor: disabled ? "default" : "pointer",
          position: "relative",
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <div
          style={{
            width: "100%",
            height: 6,
            backgroundColor: theme.controlPad,
            borderRadius: 3,
            position: "relative",
          }}
        >
          <div
            style={{
              width: `${fraction * 100}%`,
              height: "100%",
              backgroundColor: theme.accentDim,
              borderRadius: 3,
            }}
          />
          <div
            style={{
              position: "absolute",
              left: `${fraction * 100}%`,
              top: "50%",
              transform: "translate(-50%, -50%)",
              width: 18,
              height: 18,
              borderRadius: 999,
              backgroundColor: theme.controlLightSurface,
              border: `2px solid ${theme.accentDim}`,
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <View
      style={[styles.sliderTrackOuter, disabled && { opacity: 0.45 }]}
      onLayout={onLayout}
      {...(disabled ? {} : panResponder.panHandlers)}
    >
      <View style={styles.sliderTrackBg}>
        <View
          style={[styles.sliderTrackFill, { width: `${fraction * 100}%` }]}
        />
      </View>
      <View style={[styles.sliderThumb, { left: `${fraction * 100}%` }]} />
    </View>
  );
};

export default memo(CustomSlider);

const styles = StyleSheet.create({
  sliderTrackOuter: {
    height: 28,
    justifyContent: "center",
  },
  sliderTrackBg: {
    width: "100%",
    height: 7,
    backgroundColor: theme.controlPad,
    borderRadius: 4,
    overflow: "hidden",
  },
  sliderTrackFill: {
    height: "100%",
    backgroundColor: theme.accentDim,
    borderRadius: 4,
  },
  sliderThumb: {
    position: "absolute",
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.controlLightSurfaceAlt,
    borderWidth: 2,
    borderColor: theme.accentDim,
    marginLeft: -9,
    top: 5,
  },
});

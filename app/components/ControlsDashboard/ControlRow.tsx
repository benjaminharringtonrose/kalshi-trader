import React, { FC, memo, useEffect, useState } from "react";
import { View, Text, StyleSheet, TextInput } from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import { theme } from "../../utils/theme";
import { clamp, snapToStep } from "./utils";
import type { ControlDef, SliderControlDef } from "./types";
import CustomSlider from "./CustomSlider";
import { C_ACCENT_DIM, C_BORDER, C_SURFACE_ELEVATED } from "./constants";

interface ControlRowProps {
  def: ControlDef | SliderControlDef;
  value: number;
  savedValue: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}

const ControlRow: FC<ControlRowProps> = ({
  def,
  value,
  savedValue,
  onChange,
  disabled,
}) => {
  const isDirty = value !== savedValue;
  const [editing, setEditing] = useState(false);
  const [inputText, setInputText] = useState(String(value));

  useEffect(() => {
    if (!editing) setInputText(String(value));
  }, [value, editing]);

  useEffect(() => {
    if (disabled && editing) setEditing(false);
  }, [disabled, editing]);

  const commitText = () => {
    setEditing(false);
    const parsed = Number(inputText);
    if (!Number.isNaN(parsed)) {
      onChange(snapToStep(clamp(parsed, def.min, def.max), def.step, def.min));
    } else {
      setInputText(String(value));
    }
  };

  return (
    <View style={styles.controlRow}>
      <View style={styles.controlHeader}>
        <View style={styles.controlTitleWrap}>
          <Text style={styles.controlLabel}>{def.label}</Text>
          {def.sublabel ? (
            <Text style={styles.controlSubLabel}>{def.sublabel}</Text>
          ) : null}
        </View>
        {isDirty && <View style={styles.dirtyDot} />}
        <View style={styles.controlValueBox}>
          {editing && !disabled ? (
            <TextInput
              style={[
                styles.controlValueInput,
                isDirty && styles.controlValueDirty,
              ]}
              value={inputText}
              onChangeText={setInputText}
              onBlur={commitText}
              onSubmitEditing={commitText}
              keyboardType="numeric"
              selectTextOnFocus
              autoFocus
            />
          ) : (
            <HapticPressable
              onPress={() => !disabled && setEditing(true)}
              disabled={disabled}
            >
              <Text
                style={[
                  styles.controlValue,
                  isDirty && styles.controlValueDirty,
                ]}
              >
                {def.prefix}
                {def.decimals != null ? value.toFixed(def.decimals) : value}
                {def.suffix ?? ""}
              </Text>
            </HapticPressable>
          )}
        </View>
      </View>
      <View style={styles.controlBody}>
        <View style={styles.sliderContainer}>
          <CustomSlider
            value={value}
            min={def.min}
            max={def.max}
            step={def.step}
            onValueChange={onChange}
            disabled={disabled}
          />
        </View>
      </View>
      <View style={styles.rangeLabelRow}>
        <Text style={styles.rangeLabel}>
          {def.prefix}
          {def.decimals != null ? def.min.toFixed(def.decimals) : def.min}
          {def.suffix ?? ""}
        </Text>
        <Text style={styles.rangeLabel}>
          {def.prefix}
          {def.decimals != null ? def.max.toFixed(def.decimals) : def.max}
          {def.suffix ?? ""}
        </Text>
      </View>
    </View>
  );
};

export default memo(ControlRow);

const styles = StyleSheet.create({
  controlRow: {
    paddingVertical: 10,
    marginBottom: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C_BORDER,
  },
  controlHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  controlLabel: {
    color: theme.textSecondary,
    fontSize: 12,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  controlTitleWrap: {
    flex: 1,
    paddingRight: 8,
  },
  controlSubLabel: {
    marginTop: 2,
    color: theme.textSlate400,
    fontSize: 10,
    lineHeight: 14,
  },
  dirtyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.warning,
    marginLeft: 6,
  },
  controlBody: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  sliderContainer: {
    flex: 1,
  },
  controlValueBox: {
    flex: 1,
    width: 72,
    alignItems: "flex-end",
  },
  controlValue: {
    color: theme.controlLightSurface,
    fontSize: 14,
    fontFamily: "monospace",
    fontWeight: "700",
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: C_SURFACE_ELEVATED,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C_BORDER,
    textAlign: "right",
    overflow: "hidden",
  },
  controlValueDirty: {
    color: theme.warningBright,
  },
  controlValueInput: {
    color: theme.warningBright,
    fontSize: 14,
    fontFamily: "monospace",
    fontWeight: "700",
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: C_SURFACE_ELEVATED,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C_ACCENT_DIM,
    textAlign: "right",
    width: 72,
  },
  rangeLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 2,
  },
  rangeLabel: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
  },
});

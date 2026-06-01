import React, { useCallback, useMemo } from "react";
import { ScrollView, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import HapticPressable from "../HapticPressable/HapticPressable";
import { useControlsForm } from "../../context/ControlsFormContext";
import {
  DASHBOARD_SCOPE_OPTIONS,
  type DashboardScope,
} from "../../hooks/useControlsDashboard";
import { C_ACCENT } from "../ControlsDashboard/constants";
import {
  runtimeScopePickerStyles as styles,
  scopeSubtitle,
} from "./runtimeScopePickerShared";

export function useRuntimeScopePickerContent() {
  const insets = useSafeAreaInsets();
  const {
    scopeSheetOpen,
    closeScopeSheet,
    editingScope,
    selectMarketScope,
    userEdited,
    hasChanges,
    handleRevert,
  } = useControlsForm();

  const onSelect = useCallback(
    (scope: DashboardScope) => {
      if (scope === editingScope) {
        closeScopeSheet();
        return;
      }
      if (userEdited && hasChanges) {
        handleRevert();
      }
      selectMarketScope(scope);
      closeScopeSheet();
    },
    [
      closeScopeSheet,
      editingScope,
      handleRevert,
      hasChanges,
      selectMarketScope,
      userEdited,
    ],
  );

  const rows = useMemo(
    () =>
      DASHBOARD_SCOPE_OPTIONS.map((opt) => {
        const selected = editingScope === opt.scope;
        return (
          <HapticPressable
            key={opt.scope}
            style={[styles.row, selected && styles.rowSelected]}
            onPress={() => onSelect(opt.scope)}
          >
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, selected && styles.rowTitleOn]}>
                {opt.label}
              </Text>
              <Text style={styles.rowSub}>{scopeSubtitle(opt.scope)}</Text>
            </View>
            {selected ? (
              <Ionicons name="checkmark-circle" size={22} color={C_ACCENT} />
            ) : (
              <View style={styles.rowCheckEmpty} />
            )}
          </HapticPressable>
        );
      }),
    [editingScope, onSelect],
  );

  const content = (
    <View style={[styles.sheetInner, { paddingBottom: insets.bottom + 16 }]}>
      <Text style={styles.sheetTitle}>Runtime scope</Text>
      <Text style={styles.sheetSub}>
        Global settings apply everywhere. Per-market overrides merge on top for
        one Kalshi prefix.
      </Text>
      <ScrollView
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {rows}
      </ScrollView>
    </View>
  );

  return { scopeSheetOpen, closeScopeSheet, content };
}

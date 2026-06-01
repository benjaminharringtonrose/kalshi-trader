import React, { FC, memo } from "react";
import { StyleSheet, View } from "react-native";
import { ModalBottomSheet } from "@swmansion/react-native-bottom-sheet";
import { useRuntimeScopePickerContent } from "./useRuntimeScopePickerContent";
import { runtimeScopePickerStyles as styles } from "./runtimeScopePickerShared";

/** Closed = detent index 0 (height 0); open = index 1 (`content`). */
const OPEN_DETENT_INDEX = 1;
const CLOSED_DETENT_INDEX = 0;

const RuntimeScopePickerSheet: FC = () => {
  const { scopeSheetOpen, closeScopeSheet, content } =
    useRuntimeScopePickerContent();

  if (!scopeSheetOpen) {
    return null;
  }

  return (
    <ModalBottomSheet
      index={OPEN_DETENT_INDEX}
      detents={[CLOSED_DETENT_INDEX, "content"]}
      scrimColor="rgba(0, 0, 0, 0.55)"
      scrimOpacities={[0, 1]}
      onIndexChange={(idx) => {
        if (idx === CLOSED_DETENT_INDEX) {
          closeScopeSheet();
        }
      }}
      surface={
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.surface,
            { borderTopLeftRadius: 20, borderTopRightRadius: 20 },
          ]}
        />
      }
    >
      {content}
    </ModalBottomSheet>
  );
};

export default memo(RuntimeScopePickerSheet);

import React, { FC, memo } from "react";
import { StyleSheet, View } from "react-native";
import { ModalBottomSheet } from "@swmansion/react-native-bottom-sheet";
import { useRuntimeScopePickerContent } from "./useRuntimeScopePickerContent";
import { runtimeScopePickerStyles as styles } from "./runtimeScopePickerShared";

const RuntimeScopePickerSheet: FC = () => {
  const { scopeSheetOpen, closeScopeSheet, content } =
    useRuntimeScopePickerContent();

  const sheetIndex = scopeSheetOpen ? 1 : 0;

  return (
    <ModalBottomSheet
      index={sheetIndex}
      onIndexChange={(idx) => {
        if (idx === 0) closeScopeSheet();
      }}
      detents={["content"]}
      scrimColor="rgba(0, 0, 0, 0.55)"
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

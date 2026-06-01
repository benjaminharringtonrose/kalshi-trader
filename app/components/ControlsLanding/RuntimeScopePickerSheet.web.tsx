import React, { FC, memo } from "react";
import { Modal, Pressable } from "react-native";
import { useRuntimeScopePickerContent } from "./useRuntimeScopePickerContent";
import { runtimeScopePickerStyles as styles } from "./runtimeScopePickerShared";

const RuntimeScopePickerSheet: FC = () => {
  const { scopeSheetOpen, closeScopeSheet, content } =
    useRuntimeScopePickerContent();

  return (
    <Modal
      visible={scopeSheetOpen}
      transparent
      animationType="slide"
      onRequestClose={closeScopeSheet}
    >
      <Pressable style={styles.webScrim} onPress={closeScopeSheet}>
        <Pressable
          style={styles.webSheet}
          onPress={(e) => e.stopPropagation()}
        >
          {content}
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export default memo(RuntimeScopePickerSheet);

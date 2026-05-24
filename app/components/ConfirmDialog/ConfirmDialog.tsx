import React, { memo } from "react";
import { Modal, View, Text, StyleSheet } from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import { theme } from "../../utils/theme";

export type ConfirmDialogProps = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

function ConfirmDialogComponent({
  visible,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          <View style={styles.actions}>
            <HapticPressable
              onPress={onCancel}
              style={styles.actionBtn}
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
            >
              <Text style={styles.cancelText}>{cancelLabel}</Text>
            </HapticPressable>
            <HapticPressable
              onPress={onConfirm}
              style={[styles.actionBtn, styles.confirmBtn]}
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
            >
              <Text
                style={[
                  styles.confirmText,
                  destructive && styles.confirmTextDestructive,
                ]}
              >
                {confirmLabel}
              </Text>
            </HapticPressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export default memo(ConfirmDialogComponent);

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: theme.overlayHeavy,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: theme.card,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.borderStrong,
    padding: 20,
  },
  title: {
    color: theme.textOnElevated,
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 10,
  },
  message: {
    color: theme.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 20,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
  },
  actionBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 6,
  },
  confirmBtn: {
    backgroundColor: theme.accentMutedBg,
  },
  cancelText: {
    color: theme.textMuted,
    fontSize: 14,
    fontWeight: "600",
  },
  confirmText: {
    color: theme.accent,
    fontSize: 14,
    fontWeight: "600",
  },
  confirmTextDestructive: {
    color: theme.error,
  },
});

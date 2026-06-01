import React, { FC, memo, type ReactNode } from "react";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import TabScreenScroll from "../TabScreenScroll/TabScreenScroll";
import HapticPressable from "../HapticPressable/HapticPressable";
import { useControlsForm } from "../../context/ControlsFormContext";
import { theme } from "../../utils/theme";
import {
  C_ACCENT,
  C_BORDER_STRONG,
  C_SURFACE_ELEVATED,
} from "../ControlsDashboard/constants";

type Props = {
  title: string;
  overview: string;
  sectionDirty: boolean;
  scopeBanner?: string | null;
  onBackPress: () => void;
  onSave: () => void;
  onRevert: () => void;
  children: ReactNode;
};

const ControlDetailLayout: FC<Props> = ({
  title,
  overview,
  sectionDirty,
  scopeBanner,
  onBackPress,
  onSave,
  onRevert,
  children,
}) => {
  const { locked, isLoading } = useControlsForm();
  const canSave = !locked && sectionDirty && !isLoading;

  return (
    <TabScreenScroll title={title.toUpperCase()} onBackPress={onBackPress}>
      <View style={styles.overviewCard}>
        <Text style={styles.overviewLabel}>OVERVIEW</Text>
        <Text style={styles.overviewBody}>{overview}</Text>
      </View>

      {scopeBanner ? (
        <View style={styles.banner}>
          <Ionicons
            name="information-circle-outline"
            size={16}
            color={theme.warning}
          />
          <Text style={styles.bannerText}>{scopeBanner}</Text>
        </View>
      ) : null}

      {children}

      <View style={styles.infoRow}>
        <Ionicons
          name="information-circle-outline"
          size={16}
          color={theme.textSlate500}
        />
        <Text style={styles.infoText}>
          These limits help protect your account. Changes apply after Save.
        </Text>
      </View>

      {!locked && sectionDirty ? (
        <HapticPressable style={styles.revertLink} onPress={onRevert}>
          <Text style={styles.revertText}>Revert section changes</Text>
        </HapticPressable>
      ) : null}

      <HapticPressable
        style={[styles.saveOuter, !canSave && styles.saveDisabled]}
        onPress={onSave}
        disabled={!canSave}
      >
        <LinearGradient
          colors={
            canSave
              ? ["#6366f1", "#8b5cf6"]
              : ["rgba(60,60,70,0.5)", "rgba(40,40,50,0.4)"]
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.saveGradient}
        >
          {isLoading ? (
            <ActivityIndicator color={theme.textWhite} />
          ) : (
            <>
              <Ionicons
                name={locked ? "lock-closed" : "lock-open"}
                size={16}
                color={theme.textWhite}
              />
              <Text style={styles.saveText}>Save Changes</Text>
            </>
          )}
        </LinearGradient>
      </HapticPressable>
    </TabScreenScroll>
  );
};

export default memo(ControlDetailLayout);

const styles = StyleSheet.create({
  overviewCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    backgroundColor: C_SURFACE_ELEVATED,
    padding: 14,
    marginBottom: 16,
  },
  overviewLabel: {
    color: C_ACCENT,
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1,
    marginBottom: 8,
  },
  overviewBody: {
    color: theme.textSlate400,
    fontSize: 12,
    fontFamily: "monospace",
    lineHeight: 18,
  },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.warning,
    backgroundColor: theme.warningMutedBg,
    marginBottom: 12,
  },
  bannerText: {
    flex: 1,
    color: theme.warning,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 16,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginTop: 16,
    marginBottom: 12,
  },
  infoText: {
    flex: 1,
    color: theme.textSlate500,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 16,
  },
  revertLink: {
    alignSelf: "center",
    marginBottom: 12,
  },
  revertText: {
    color: theme.textSlate400,
    fontSize: 12,
    fontFamily: "monospace",
    textDecorationLine: "underline",
  },
  saveOuter: {
    marginTop: 8,
    marginBottom: 24,
    borderRadius: 14,
    overflow: "hidden",
  },
  saveDisabled: {
    opacity: 0.55,
  },
  saveGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 16,
  },
  saveText: {
    color: theme.textWhite,
    fontSize: 15,
    fontWeight: "800",
    fontFamily: "monospace",
  },
});

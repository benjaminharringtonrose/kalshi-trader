import { StyleSheet } from "react-native";
import { dashboardPanelContainer } from "../../constants/dashboardChrome";
import { theme } from "../../utils/theme";
import { STATUS_BAR_ACTION_BTN_MIN_WIDTH } from "./constants";

export const styles = StyleSheet.create({
  container: {
    ...dashboardPanelContainer,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  statusColumn: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  /** Fade wrapper only — RN `View` below owns row layout (`Animated.View` + `gap` is flaky on-device). */
  stateSkeletonFadeHost: {
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  /** Matches `dot` + `stateText` inline cluster (no duplicate `flexWrap` on Reanimated wrapper). */
  stateSkeletonCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "nowrap",
    flexShrink: 1,
    paddingTop: 4,
    paddingBottom: 5,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  stateText: {
    fontWeight: "700",
    fontSize: 14,
    fontFamily: "monospace",
  },
  stateSkeletonDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  /** ~RUNNING / PAUSED at 14px monospace */
  stateSkeletonLabel: {
    width: 92,
    height: 15,
  },
  paperBadge: {
    backgroundColor: theme.accentMutedBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  paperText: {
    color: theme.accent,
    fontSize: 11,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  liveBadge: {
    backgroundColor: theme.successEmphasisBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  liveText: {
    color: theme.successEmphasisText,
    fontSize: 11,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  /** Roughly matches padded `PAPER` / `LIVE` badge height before mode is resolved from Firestore. */
  paperLiveBadgeSkeleton: {
    width: 58,
    height: 17,
    marginLeft: 8,
  },
  actions: {
    flexDirection: "row",
    gap: 6,
    alignSelf: "flex-end",
    flexShrink: 0,
  },
  actionsSkeletonFadeHost: {
    alignSelf: "flex-end",
    flexShrink: 0,
  },
  /** Wider than default `ActionButton` minWidth so “Resume (idle)” fits; same navy + blue label as elsewhere. */
  statusActionWidth: {
    minWidth: STATUS_BAR_ACTION_BTN_MIN_WIDTH,
  },
  /** Same outer box as merged `ActionButton` + `statusActionWide`; in-flow min height (absolute-fill child). */
  statusActionSkeletonWrap: {
    backgroundColor: theme.transparent,
    overflow: "hidden",
    /** `ActionButton`: paddingVertical 4×2 + btnText lineHeight 13 */
    minHeight: 21,
  },
});

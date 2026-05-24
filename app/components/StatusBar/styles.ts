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
    /** Match column height to the action buttons so the left block can space text vertically. */
    alignItems: "stretch",
  },
  statusColumn: {
    flex: 1,
    minWidth: 0,
    justifyContent: "space-between",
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
  },
  scanInfoBlock: {
    flex: 1,
    justifyContent: "flex-end",
    minHeight: 28,
  },
  scanInfoText: {
    /** Line up with state label (dot 10 + row gap 8). */
    color: theme.textMuted,
    fontSize: 12,
    fontFamily: "monospace",
  },
  scanSkeletonFadeHost: {
    alignSelf: "stretch",
    width: "100%",
  },
  scanSkeletonRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
  },
  scanSkeletonScans: {
    width: 128,
    height: 13,
  },
  scanSkeletonLast: {
    width: 172,
    height: 13,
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
    width: 10,
    height: 10,
    borderRadius: 5,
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
    flexDirection: "column",
    gap: 6,
    alignSelf: "flex-end",
    /** Keep button stack top-aligned; row height still follows this column. */
    justifyContent: "flex-start",
    minWidth: STATUS_BAR_ACTION_BTN_MIN_WIDTH,
  },
  /** Fade host avoids Reanimated sizing `gap` on the stacked action skeleton placeholders. */
  actionsSkeletonFadeHost: {
    alignSelf: "flex-end",
    minWidth: STATUS_BAR_ACTION_BTN_MIN_WIDTH,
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

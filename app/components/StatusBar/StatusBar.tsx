import React, { memo, type FC } from "react";
import {
  View,
  Text,
  Alert as RNAlert,
  Platform,
  StyleSheet,
} from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import ActionButton from "../ActionButton/ActionButton";
import { theme } from "../../utils/theme";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotConnected,
  selectBotRisk,
  selectBotStatus,
} from "../../store/selectors";
import { useSendCommandMutation } from "../../store/commandsApi";
import { isEntryHourHardBlockedNow } from "../../utils/entryHoursBlocked";
import { resolvePaperTradingDisplay } from "../../utils/resolvePaperTradingDisplay";
import { styles as actionButtonStyles } from "../ActionButton/styles";
import Skeleton from "../Skeleton/Skeleton";
import SkeletonPanelFade from "../Skeleton/SkeletonPanelFade";
import { styles } from "./styles";

type StatusBarProps = {
  /**
   * When false, Pause / Dry run / Reset render as shimmer skeletons instead of actionable buttons until ready
   * (e.g. dashboard P&L chart + history).
   */
  showActionButtons?: boolean;
};

const StatusBar: FC<StatusBarProps> = ({ showActionButtons = true }) => {
  const status = useSelector(selectBotStatus);
  const risk = useSelector(selectBotRisk);
  const cfg = useSelector(selectBotConfig);
  const connected = useSelector(selectBotConnected);

  const [sendCommand, { isLoading: toggling }] = useSendCommandMutation();

  const isPaused = status?.paused ?? false;
  /** Before first `bot/state` snapshot, Redux defaults `connected` false — avoid flashing DISCONNECTED. */
  const awaitingBotState = status === null && !connected;
  const pausedDuringRestrictedEntryHours =
    isPaused &&
    (status?.pausedByEntryHours === true ||
      (status?.pausedByEntryHours == null && isEntryHourHardBlockedNow(cfg)));
  const botRuntimeState = awaitingBotState
    ? null
    : !connected
      ? "DISCONNECTED"
      : isPaused
        ? "PAUSED"
        : "RUNNING";

  const paperDisplay = resolvePaperTradingDisplay(status, cfg);
  const paperBalance = status?.paperBalance ?? risk?.paperBalance ?? null;

  const stateColor =
    botRuntimeState === null
      ? theme.textMuted
      : botRuntimeState === "RUNNING"
        ? theme.success
        : botRuntimeState === "PAUSED"
          ? theme.warning
          : theme.error;

  const handlePauseResume = () => {
    sendCommand({ command: isPaused ? "resume" : "pause" });
  };

  const handleDryRun = () => {
    const msg =
      "Run one full trading cycle without placing trades (no entries, exits, or settlements)?";
    const run = () => sendCommand({ command: "dry_run_cycle" });
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(msg)) run();
      return;
    }
    RNAlert.alert("Dry run", msg, [
      { text: "Cancel", style: "cancel" },
      { text: "Run", onPress: run },
    ]);
  };

  const handleReset = () => {
    const runReset = () => sendCommand({ command: "reset_paper" });
    const msg = "Reset all paper trades, positions, and balance?";
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(msg)) runReset();
      return;
    }
    RNAlert.alert("Reset Paper", msg, [
      { text: "Cancel", style: "cancel" },
      { text: "Reset", style: "destructive", onPress: runReset },
    ]);
  };

  const handleTogglePaper = () => {
    if (paperDisplay === "unknown") return;
    const isPaperNow = paperDisplay === "paper";
    const target = isPaperNow ? "LIVE" : "PAPER";
    const msg = `Switch to ${target} trading?${!isPaperNow ? "" : " Real money will be used."}`;
    const run = () => sendCommand({ command: "toggle_paper" });
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(msg)) run();
      return;
    }
    RNAlert.alert(`Switch to ${target}`, msg, [
      { text: "Cancel", style: "cancel" },
      {
        text: target,
        style: isPaperNow ? "destructive" : "default",
        onPress: run,
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={styles.statusColumn}>
          <View style={styles.statusRow}>
            {awaitingBotState ? (
              <SkeletonPanelFade style={styles.stateSkeletonFadeHost}>
                <View style={styles.stateSkeletonCluster}>
                  <Skeleton borderRadius={5} style={styles.stateSkeletonDot} />
                  <Skeleton
                    borderRadius={4}
                    style={styles.stateSkeletonLabel}
                  />
                </View>
              </SkeletonPanelFade>
            ) : (
              <>
                <View style={[styles.dot, { backgroundColor: stateColor }]} />
                <Text style={[styles.stateText, { color: stateColor }]}>
                  {botRuntimeState}
                </Text>
              </>
            )}
            <HapticPressable
              onPress={handleTogglePaper}
              disabled={toggling || paperDisplay === "unknown"}
            >
              {paperDisplay === "unknown" ? (
                <SkeletonPanelFade>
                  <Skeleton
                    borderRadius={4}
                    style={styles.paperLiveBadgeSkeleton}
                  />
                </SkeletonPanelFade>
              ) : paperDisplay === "paper" ? (
                <View style={styles.paperBadge}>
                  <Text style={styles.paperText}>
                    PAPER
                    {paperBalance != null
                      ? ` $${Number(paperBalance).toFixed(0)}`
                      : ""}
                  </Text>
                </View>
              ) : (
                <View style={styles.liveBadge}>
                  <Text style={styles.liveText}>LIVE</Text>
                </View>
              )}
            </HapticPressable>
          </View>
          <View style={styles.scanInfoBlock}>
            {status != null ? (
              <Text style={styles.scanInfoText}>
                Scans: {status.scanCount ?? 0}
                {"  "}Last:{" "}
                {status.lastScanAt
                  ? new Date(status.lastScanAt).toLocaleTimeString()
                  : "--"}
              </Text>
            ) : (
              <SkeletonPanelFade style={styles.scanSkeletonFadeHost}>
                <View style={styles.scanSkeletonRow}>
                  <Skeleton borderRadius={3} style={styles.scanSkeletonScans} />
                  <Skeleton borderRadius={3} style={styles.scanSkeletonLast} />
                </View>
              </SkeletonPanelFade>
            )}
          </View>
        </View>
        {showActionButtons ? (
          <View style={styles.actions}>
            <ActionButton
              iconName={
                isPaused
                  ? pausedDuringRestrictedEntryHours
                    ? "snooze"
                    : "play-arrow"
                  : "pause"
              }
              iconSize={16}
              accessibilityLabel={
                isPaused
                  ? pausedDuringRestrictedEntryHours
                    ? "Resume (idle)"
                    : "Resume"
                  : "Pause"
              }
              onPress={handlePauseResume}
              disabled={toggling}
              style={styles.statusActionWidth}
            />
            <ActionButton
              iconName="sync"
              iconSize={16}
              accessibilityLabel="Dry run"
              onPress={handleDryRun}
              disabled={toggling}
              style={styles.statusActionWidth}
            />
            {paperDisplay === "paper" ? (
              <ActionButton
                label="Reset"
                onPress={handleReset}
                disabled={toggling}
                style={styles.statusActionWidth}
              />
            ) : null}
          </View>
        ) : (
          <SkeletonPanelFade style={styles.actionsSkeletonFadeHost}>
            <View style={styles.actions}>
              {[...Array(2)].map((_, idx) => (
                <View
                  key={`action-skel-${idx}`}
                  pointerEvents="none"
                  style={[
                    actionButtonStyles.btn,
                    styles.statusActionWidth,
                    styles.statusActionSkeletonWrap,
                  ]}
                >
                  <Skeleton borderRadius={4} style={StyleSheet.absoluteFill} />
                </View>
              ))}
            </View>
          </SkeletonPanelFade>
        )}
      </View>
    </View>
  );
};

export default memo(StatusBar);

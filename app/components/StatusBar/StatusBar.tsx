import React, { memo, useState, type FC } from "react";
import { View, Text, StyleSheet } from "react-native";
import { theme } from "../../utils/theme";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotConnected,
  selectBotRisk,
  selectBotStatus,
} from "../../store/selectors";
import { useSendCommandMutation } from "../../store/commandsApi";
import { useToast } from "../../context/ToastContext";
import { isEntryHourHardBlockedNow } from "../../utils/entryHoursBlocked";
import { resolvePaperTradingDisplay } from "../../utils/resolvePaperTradingDisplay";
import { styles as actionButtonStyles } from "../ActionButton/styles";
import Skeleton from "../Skeleton/Skeleton";
import SkeletonPanelFade from "../Skeleton/SkeletonPanelFade";
import ActionButton from "../ActionButton/ActionButton";
import { styles } from "./styles";

type StatusBarProps = {
  /**
   * When false, Pause / Dry run render as shimmer skeletons instead of actionable buttons until ready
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
  const { showToast } = useToast();
  const [dryRunLoading, setDryRunLoading] = useState(false);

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

  const runDryRunCycle = async () => {
    setDryRunLoading(true);
    try {
      await sendCommand({ command: "dry_run_cycle" }).unwrap();
      showToast({ message: "Dry run successful", type: "success" });
    } catch {
      showToast({ message: "Dry run failed", type: "error" });
    } finally {
      setDryRunLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={styles.statusColumn}>
          <View style={styles.statusRow}>
            {awaitingBotState ? (
              <SkeletonPanelFade style={styles.stateSkeletonFadeHost}>
                <View style={styles.stateSkeletonCluster}>
                  <Skeleton borderRadius={6} style={styles.stateSkeletonDot} />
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
          </View>
        </View>
        {showActionButtons ? (
          <View style={styles.actions}>
            <ActionButton
              iconName={isPaused ? "play-arrow" : "pause"}
              iconSize={16}
              accessibilityLabel={
                isPaused
                  ? pausedDuringRestrictedEntryHours
                    ? "Resume (idle)"
                    : "Resume"
                  : "Pause"
              }
              onPress={handlePauseResume}
              style={styles.statusActionWidth}
            />
            <ActionButton
              iconName="sync"
              iconSize={16}
              accessibilityLabel="Dry run"
              onPress={runDryRunCycle}
              loading={dryRunLoading}
              loadingSpinDirection="counterclockwise"
              disabled={toggling || dryRunLoading}
              style={styles.statusActionWidth}
            />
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

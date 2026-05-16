import React, { memo, type FC } from "react";
import {
  View,
  Text,
  Alert as RNAlert,
  Platform,
} from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import ActionButton from "../ActionButton/ActionButton";
import { theme } from "../../lib/theme";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotConnected,
  selectBotRisk,
  selectBotStatus,
} from "../../store/selectors";
import { useSendCommandMutation } from "../../store/commandsApi";
import { isEntryHourHardBlockedNow } from "../../lib/entryHoursBlocked";
import { styles } from "./styles";

type StatusBarProps = {
  /** When false, hides PAUSE / Dry Run / RESET (e.g. until home P&L chart data is ready). */
  showActionButtons?: boolean;
};

const StatusBar: FC<StatusBarProps> = ({
  showActionButtons = true,
}) => {
  const status = useSelector(selectBotStatus);
  const risk = useSelector(selectBotRisk);
  const cfg = useSelector(selectBotConfig);
  const connected = useSelector(selectBotConnected);

  const [sendCommand, { isLoading: toggling }] = useSendCommandMutation();

  const isPaused = status?.paused ?? false;
  const pausedDuringRestrictedEntryHours =
    isPaused &&
    (status?.pausedByEntryHours === true ||
      (status?.pausedByEntryHours == null && isEntryHourHardBlockedNow(cfg)));
  const botState = !connected
    ? "DISCONNECTED"
    : isPaused
      ? "PAUSED"
      : "RUNNING";

  /** Firestore `bot/state` updates immediately on toggle; `bot/config` only updates each engine cycle. */
  const isPaper =
    typeof status?.paperTradeOverride === "boolean"
      ? status.paperTradeOverride
      : (cfg?.paperTrade ?? true);
  const paperBalance = status?.paperBalance ?? risk?.paperBalance ?? null;

  const stateColor =
    botState === "RUNNING"
      ? theme.success
      : botState === "PAUSED"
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
    const target = isPaper ? "LIVE" : "PAPER";
    const msg = `Switch to ${target} trading?${!isPaper ? "" : " Real money will be used."}`;
    const run = () => sendCommand({ command: "toggle_paper" });
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(msg)) run();
      return;
    }
    RNAlert.alert(`Switch to ${target}`, msg, [
      { text: "Cancel", style: "cancel" },
      {
        text: target,
        style: isPaper ? "destructive" : "default",
        onPress: run,
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={styles.statusColumn}>
          <View style={styles.statusRow}>
            <View style={[styles.dot, { backgroundColor: stateColor }]} />
            <Text style={[styles.stateText, { color: stateColor }]}>
              {botState}
            </Text>
            <HapticPressable onPress={handleTogglePaper} disabled={toggling}>
              {isPaper ? (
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
          <View
            style={{
              flex: 1,
              justifyContent: "flex-end",
              minHeight: 28,
            }}
          >
            <Text style={styles.scanInfoText}>
              Scans: {status?.scanCount ?? 0}
              {"  "}Last:{" "}
              {status?.lastScanAt
                ? new Date(status.lastScanAt).toLocaleTimeString()
                : "--"}
            </Text>
          </View>
        </View>
        {showActionButtons ? (
          <View style={styles.actions}>
            <ActionButton
              label={
                isPaused
                  ? pausedDuringRestrictedEntryHours
                    ? "Resume (idle)"
                    : "Resume"
                  : "Pause"
              }
              onPress={handlePauseResume}
              disabled={toggling}
              style={styles.statusActionWide}
            />
            <ActionButton
              label="Dry run"
              onPress={handleDryRun}
              disabled={toggling}
              style={styles.statusActionWide}
            />
            {isPaper ? (
              <ActionButton
                label="Reset"
                onPress={handleReset}
                disabled={toggling}
                style={styles.statusActionWide}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
};

export default memo(StatusBar);

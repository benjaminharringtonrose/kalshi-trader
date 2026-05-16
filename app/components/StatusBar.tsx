import React from "react";
import {
  View,
  Text,
  StyleSheet,
  Alert as RNAlert,
  Platform,
} from "react-native";
import HapticPressable from "./HapticPressable";
import ActionButton from "./ActionButton";
import { theme } from "../lib/theme";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotConnected,
  selectBotRisk,
  selectBotStatus,
} from "../store/selectors";
import { useSendCommandMutation } from "../store/commandsApi";
import { isEntryHourHardBlockedNow } from "../lib/entryHoursBlocked";

/** Shared width for PAUSE / Dry Run / RESET column (fits “Resume (idle)”). */
const ACTION_BTN_MIN_WIDTH = 132;

type StatusBarProps = {
  /** When false, hides PAUSE / Dry Run / RESET (e.g. until home P&L chart data is ready). */
  showActionButtons?: boolean;
};

export default function StatusBar({
  showActionButtons = true,
}: StatusBarProps) {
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
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.panel,
    padding: 12,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.border,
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
  scanInfoText: {
    /** Line up with state label (dot 10 + row gap 8). */
    color: theme.textMuted,
    fontSize: 12,
    fontFamily: "monospace",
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
  actions: {
    flexDirection: "column",
    gap: 6,
    alignSelf: "flex-end",
    /** Keep button stack top-aligned; row height still follows this column. */
    justifyContent: "flex-start",
    minWidth: ACTION_BTN_MIN_WIDTH,
  },
  /** Wider than default `ActionButton` minWidth so “Resume (idle)” fits; same navy + blue label as elsewhere. */
  statusActionWide: {
    minWidth: ACTION_BTN_MIN_WIDTH,
  },
});

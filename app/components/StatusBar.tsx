import React from "react";
import {
  View,
  Text,
  StyleSheet,
  Alert as RNAlert,
  Platform,
} from "react-native";
import HapticPressable from "./HapticPressable";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { useSendCommandMutation } from "../store/commandsApi";
import { isEntryHourHardBlockedNow } from "../lib/entryHoursBlocked";

/** Shared width for PAUSE / DRY RUN / RESET column (fits “Resume (idle)”). */
const ACTION_BTN_MIN_WIDTH = 132;

type StatusBarProps = {
  /** When false, hides PAUSE / DRY RUN / RESET (e.g. until home P&L chart data is ready). */
  showActionButtons?: boolean;
};

export default function StatusBar({
  showActionButtons = true,
}: StatusBarProps) {
  const status = useSelector((s: RootState) => s.bot.status);
  const risk = useSelector((s: RootState) => s.bot.risk);
  const cfg = useSelector((s: RootState) => s.bot.config);
  const connected = useSelector((s: RootState) => s.bot.connected);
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
      ? "#10b981"
      : botState === "PAUSED"
        ? "#f59e0b"
        : "#ef4444";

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
          <Text style={styles.scanInfoText}>
            Scans: {status?.scanCount ?? 0}
            {"  "}Last:{" "}
            {status?.lastScanAt
              ? new Date(status.lastScanAt).toLocaleTimeString()
              : "--"}
          </Text>
        </View>
        {showActionButtons ? (
          <View style={styles.actions}>
            <HapticPressable
              style={styles.btn}
              onPress={handlePauseResume}
              disabled={toggling}
            >
              <Text style={styles.btnText}>
                {isPaused
                  ? pausedDuringRestrictedEntryHours
                    ? "Resume (idle)"
                    : "RESUME"
                  : "PAUSE"}
              </Text>
            </HapticPressable>
            <HapticPressable
              style={[styles.btn, styles.dryRunBtn]}
              onPress={handleDryRun}
              disabled={toggling}
            >
              <Text style={styles.btnText}>DRY RUN</Text>
            </HapticPressable>
            {isPaper && (
              <HapticPressable
                style={[styles.btn, styles.resetBtn]}
                onPress={handleReset}
                disabled={toggling}
              >
                <Text style={styles.btnText}>RESET</Text>
              </HapticPressable>
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#111827",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#1f2937",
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
    color: "#9ca3af",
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
    backgroundColor: "#1e3a5f",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  paperText: {
    color: "#60a5fa",
    fontSize: 11,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  liveBadge: {
    backgroundColor: "#14532d",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  liveText: {
    color: "#4ade80",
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
  btn: {
    backgroundColor: "#374151",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
    minWidth: ACTION_BTN_MIN_WIDTH,
    alignItems: "center",
  },
  resetBtn: {
    backgroundColor: "#7f1d1d",
  },
  dryRunBtn: {
    backgroundColor: "#1e3a8a",
  },
  btnText: {
    color: "#d1d5db",
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace",
    textAlign: "center",
  },
});

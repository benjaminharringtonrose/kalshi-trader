import React from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Alert as RNAlert,
  Platform,
} from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { useSendCommandMutation } from "../store/commandsApi";

export default function StatusBar() {
  const status = useSelector((s: RootState) => s.bot.status);
  const risk = useSelector((s: RootState) => s.bot.risk);
  const cfg = useSelector((s: RootState) => s.bot.config);
  const connected = useSelector((s: RootState) => s.bot.connected);
  const [sendCommand, { isLoading: toggling }] = useSendCommandMutation();

  const isPaused = status?.paused ?? false;
  const botState = !connected ? "DISCONNECTED" : isPaused ? "PAUSED" : "RUNNING";

  /** Firestore `bot/state` updates immediately on toggle; `bot/config` only updates each engine cycle. */
  const isPaper =
    typeof status?.paperTradeOverride === "boolean"
      ? status.paperTradeOverride
      : (cfg?.paperTrade ?? true);
  const paperBalance =
    status?.paperBalance ?? risk?.paperBalance ?? null;

  const stateColor =
    botState === "RUNNING"
      ? "#10b981"
      : botState === "PAUSED"
        ? "#f59e0b"
        : "#ef4444";

  const handlePauseResume = () => {
    sendCommand({ command: isPaused ? "resume" : "pause" });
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
      { text: target, style: isPaper ? "destructive" : "default", onPress: run },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={styles.statusRow}>
          <View style={[styles.dot, { backgroundColor: stateColor }]} />
          <Text style={[styles.stateText, { color: stateColor }]}>{botState}</Text>
          <Pressable onPress={handleTogglePaper} disabled={toggling}>
            {isPaper ? (
              <View style={styles.paperBadge}>
                <Text style={styles.paperText}>
                  PAPER{paperBalance != null ? ` $${Number(paperBalance).toFixed(0)}` : ""}
                </Text>
              </View>
            ) : (
              <View style={styles.liveBadge}>
                <Text style={styles.liveText}>
                  LIVE{cfg ? ` $${cfg.totalCapitalLimit}` : ""}
                </Text>
              </View>
            )}
          </Pressable>
        </View>
        <View style={styles.actions}>
          <Pressable style={styles.btn} onPress={handlePauseResume}>
            <Text style={styles.btnText}>{isPaused ? "RESUME" : "PAUSE"}</Text>
          </Pressable>
          {isPaper && (
            <Pressable style={[styles.btn, styles.resetBtn]} onPress={handleReset}>
              <Text style={styles.btnText}>RESET</Text>
            </Pressable>
          )}
        </View>
      </View>
      <View style={styles.infoRow}>
        <Text style={styles.infoText}>
          Scans: {status?.scanCount ?? 0}
          {"  "}Last: {status?.lastScanAt ? new Date(status.lastScanAt).toLocaleTimeString() : "--"}
        </Text>
      </View>
      {cfg && (
        <View style={styles.configRow}>
          <Text style={styles.configText}>
            edge {cfg.minEdgePct}% | vol {cfg.minVolume / 1000}k |{" "}
            {cfg.shortTermOnly
              ? `short ${cfg.shortTermMinCloseMinutes}m-${cfg.shortTermMaxCloseHours}h`
              : `close >=${cfg.minCloseHours}h`}
            {" "}| pos ${cfg.maxPositionSize} | open {cfg.maxOpenPositions} | dloss ${cfg.dailyLossLimit} | cap ${cfg.totalCapitalLimit}
          </Text>
        </View>
      )}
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
    alignItems: "center",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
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
    flexDirection: "row",
    gap: 8,
  },
  btn: {
    backgroundColor: "#374151",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
  },
  resetBtn: {
    backgroundColor: "#7f1d1d",
  },
  btnText: {
    color: "#d1d5db",
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  infoRow: {
    marginTop: 8,
  },
  infoText: {
    color: "#9ca3af",
    fontSize: 12,
    fontFamily: "monospace",
  },
  configRow: {
    marginTop: 4,
  },
  configText: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
  },
});

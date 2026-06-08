import React, { memo, useCallback, useState, type FC } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useAppSelector } from "../../store/store";
import TabScreenScroll from "../../components/TabScreenScroll/TabScreenScroll";
import HapticPressable from "../../components/HapticPressable/HapticPressable";
import ToggleSwitch from "../../components/ToggleSwitch/ToggleSwitch";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import { useToast } from "../../context/ToastContext";
import {
  formatCommandError,
  useSendCommandMutation,
} from "../../store/commandsApi";
import {
  selectBotConfig,
  selectBotRisk,
  selectBotStatus,
} from "../../store/selectors";
import { resolvePaperTradingDisplay } from "../../utils/resolvePaperTradingDisplay";
import { theme } from "../../utils/theme";
import {
  C_ACCENT,
  C_BORDER_STRONG,
  C_SURFACE_ELEVATED,
} from "../../components/ControlsDashboard/constants";

const FUND_PRESETS = [100, 500, 1000, 5000] as const;

function parseFundAmount(raw: string): number | null {
  const trimmed = raw.trim().replace(/,/g, "");
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function formatUsd(n: number): string {
  return n.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const ControlsPaperTradingScreen: FC = () => {
  const navigation = useNavigation();
  const { showToast } = useToast();
  const status = useAppSelector(selectBotStatus);
  const risk = useAppSelector(selectBotRisk);
  const cfg = useAppSelector(selectBotConfig);
  const paperDisplay = resolvePaperTradingDisplay(status, cfg);
  const paperBalance = status?.paperBalance ?? risk?.paperBalance ?? null;

  const [sendCommand, { isLoading: commandLoading }] =
    useSendCommandMutation();

  const [fundInput, setFundInput] = useState("500");
  const [toggleConfirmVisible, setToggleConfirmVisible] = useState(false);
  const [targetPaper, setTargetPaper] = useState<boolean | null>(null);
  const [resetConfirmVisible, setResetConfirmVisible] = useState(false);

  const isPaper = paperDisplay === "paper";
  const switchingToLive = targetPaper === false;

  const runFund = useCallback(async () => {
    const amount = parseFundAmount(fundInput);
    if (amount == null) {
      showToast({ message: "Enter a positive amount", type: "error" });
      return;
    }
    try {
      const result = await sendCommand({
        command: "fund_paper",
        amount,
      }).unwrap();
      showToast({ message: result.message, type: "success" });
    } catch (err) {
      showToast({ message: formatCommandError(err), type: "error" });
    }
  }, [fundInput, sendCommand, showToast]);

  const handleToggleConfirm = () => {
    setToggleConfirmVisible(false);
    setTargetPaper(null);
    void sendCommand({ command: "toggle_paper" })
      .unwrap()
      .then((r) => showToast({ message: r.message, type: "success" }))
      .catch((err) =>
        showToast({ message: formatCommandError(err), type: "error" }),
      );
  };

  const handleResetConfirm = () => {
    setResetConfirmVisible(false);
    void sendCommand({ command: "reset_paper" })
      .unwrap()
      .then((r) => showToast({ message: r.message, type: "success" }))
      .catch((err) =>
        showToast({ message: formatCommandError(err), type: "error" }),
      );
  };

  return (
    <>
      <ConfirmDialog
        visible={toggleConfirmVisible}
        title={switchingToLive ? "Switch to LIVE" : "Switch to PAPER"}
        message={
          switchingToLive
            ? "Switch to live trading? Real money will be used."
            : "Switch to paper trading? Trades will be simulated with paper balance."
        }
        confirmLabel={switchingToLive ? "LIVE" : "PAPER"}
        destructive={switchingToLive}
        onConfirm={handleToggleConfirm}
        onCancel={() => {
          setToggleConfirmVisible(false);
          setTargetPaper(null);
        }}
      />
      <ConfirmDialog
        visible={resetConfirmVisible}
        title="Reset paper account"
        message="Resets paper balance to the server default, clears open positions, and archives paper trades (hidden in the app but kept for AI training). Live trades are not changed. Scan stats reset. This cannot be undone."
        confirmLabel="Reset"
        destructive
        onConfirm={handleResetConfirm}
        onCancel={() => setResetConfirmVisible(false)}
      />

      <TabScreenScroll
        title="PAPER TRADING"
        onBackPress={() => navigation.goBack()}
      >
        <View style={styles.overviewCard}>
          <Text style={styles.overviewLabel}>OVERVIEW</Text>
          <Text style={styles.overviewBody}>
            Paper mode simulates entries and settlements against your paper
            balance. Add funds here without placing live orders.
          </Text>
        </View>

        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>PAPER BALANCE</Text>
          <Text style={styles.balanceValue}>
            {paperBalance != null ? `$${formatUsd(paperBalance)}` : "—"}
          </Text>
          <Text style={styles.balanceMeta}>
            Mode:{" "}
            {paperDisplay === "unknown"
              ? "…"
              : paperDisplay === "paper"
                ? "PAPER (active)"
                : "LIVE (active)"}
          </Text>
        </View>

        <View style={styles.rowCard}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Paper trading mode</Text>
            <Text style={styles.rowSub}>
              Bot uses paper balance when enabled
            </Text>
          </View>
          <ToggleSwitch
            value={isPaper}
            disabled={paperDisplay === "unknown" || commandLoading}
            onValueChange={(next) => {
              if (paperDisplay === "unknown" || next === isPaper) return;
              setTargetPaper(next);
              setToggleConfirmVisible(true);
            }}
            accessibilityLabel="Paper trading mode"
          />
        </View>

        <Text style={styles.sectionLabel}>ADD FUNDS</Text>
        <View style={styles.fundCard}>
          <Text style={styles.fundHint}>
            Deposits add to your current paper balance immediately.
          </Text>
          <View style={styles.presetRow}>
            {FUND_PRESETS.map((preset) => (
              <HapticPressable
                key={preset}
                style={[
                  styles.presetChip,
                  fundInput === String(preset) && styles.presetChipActive,
                ]}
                onPress={() => setFundInput(String(preset))}
              >
                <Text
                  style={[
                    styles.presetChipText,
                    fundInput === String(preset) && styles.presetChipTextActive,
                  ]}
                >
                  +${preset}
                </Text>
              </HapticPressable>
            ))}
          </View>
          <Text style={styles.inputLabel}>Amount (USD)</Text>
          <TextInput
            style={styles.amountInput}
            value={fundInput}
            onChangeText={setFundInput}
            keyboardType="decimal-pad"
            placeholder="500"
            placeholderTextColor={theme.textSlate500}
            editable={!commandLoading}
          />
          <HapticPressable
            style={[styles.fundBtnOuter, commandLoading && styles.btnDisabled]}
            onPress={() => void runFund()}
            disabled={commandLoading}
          >
            <LinearGradient
              colors={["#22c55e", "#16a34a"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.fundBtnGradient}
            >
              {commandLoading ? (
                <ActivityIndicator color={theme.textWhite} />
              ) : (
                <>
                  <Ionicons
                    name="add-circle-outline"
                    size={18}
                    color={theme.textWhite}
                  />
                  <Text style={styles.fundBtnText}>Add to paper balance</Text>
                </>
              )}
            </LinearGradient>
          </HapticPressable>
        </View>

        <Text style={styles.sectionLabel}>ADVANCED</Text>
        <HapticPressable
          style={styles.resetLink}
          onPress={() => setResetConfirmVisible(true)}
          disabled={commandLoading}
        >
          <Ionicons name="warning-outline" size={16} color={theme.error} />
          <Text style={styles.resetLinkText}>Reset paper account…</Text>
        </HapticPressable>
      </TabScreenScroll>
    </>
  );
};

export default memo(ControlsPaperTradingScreen);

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
  balanceCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(74, 222, 128, 0.35)",
    backgroundColor: "rgba(16, 185, 129, 0.08)",
    padding: 16,
    marginBottom: 14,
  },
  balanceLabel: {
    color: "#4ade80",
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  balanceValue: {
    color: theme.controlLightSurface,
    fontSize: 28,
    fontWeight: "800",
    fontFamily: "monospace",
    marginBottom: 8,
  },
  balanceMeta: {
    color: theme.textSlate500,
    fontSize: 11,
    fontFamily: "monospace",
  },
  rowCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    backgroundColor: C_SURFACE_ELEVATED,
    padding: 14,
    marginBottom: 20,
    gap: 12,
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    color: theme.controlLightSurface,
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
    marginBottom: 4,
  },
  rowSub: {
    color: theme.textSlate500,
    fontSize: 10,
    fontFamily: "monospace",
    lineHeight: 14,
  },
  sectionLabel: {
    color: theme.textSlate500,
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.4,
    marginBottom: 10,
  },
  fundCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    backgroundColor: C_SURFACE_ELEVATED,
    padding: 14,
    marginBottom: 20,
  },
  fundHint: {
    color: theme.textSlate500,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 16,
    marginBottom: 12,
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 14,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.cardInset,
  },
  presetChipActive: {
    borderColor: "rgba(74, 222, 128, 0.5)",
    backgroundColor: "rgba(16, 185, 129, 0.12)",
  },
  presetChipText: {
    color: theme.textSlate400,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  presetChipTextActive: {
    color: "#4ade80",
  },
  inputLabel: {
    color: theme.textSlate500,
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 6,
  },
  amountInput: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    backgroundColor: theme.cardInset,
    color: theme.controlLightSurface,
    fontSize: 16,
    fontFamily: "monospace",
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  fundBtnOuter: {
    borderRadius: 12,
    overflow: "hidden",
  },
  fundBtnGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
  },
  fundBtnText: {
    color: theme.textWhite,
    fontSize: 13,
    fontWeight: "800",
    fontFamily: "monospace",
  },
  btnDisabled: {
    opacity: 0.6,
  },
  resetLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    marginBottom: 24,
  },
  resetLinkText: {
    color: theme.error,
    fontSize: 12,
    fontFamily: "monospace",
    fontWeight: "600",
  },
});

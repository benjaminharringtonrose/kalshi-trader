import React, { memo, useState, type FC } from "react";
import { View, Text } from "react-native";
import { useAppSelector } from "../../store/store";
import {
  selectBotConfig,
  selectBotRisk,
  selectBotStatus,
} from "../../store/selectors";
import { useSendCommandMutation } from "../../store/commandsApi";
import { resolvePaperTradingDisplay } from "../../utils/resolvePaperTradingDisplay";
import ToggleSwitch from "../ToggleSwitch/ToggleSwitch";
import ConfirmDialog from "../ConfirmDialog/ConfirmDialog";
import PaperTradingToggleSkeleton from "./PaperTradingToggleSkeleton";
import { styles } from "./styles";

const PaperTradingToggle: FC = () => {
  const status = useAppSelector(selectBotStatus);
  const risk = useAppSelector(selectBotRisk);
  const cfg = useAppSelector(selectBotConfig);
  const paperDisplay = resolvePaperTradingDisplay(status, cfg);
  const paperBalance = status?.paperBalance ?? risk?.paperBalance ?? null;

  const [sendCommand, { isLoading: toggling }] = useSendCommandMutation();
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [targetPaper, setTargetPaper] = useState<boolean | null>(null);

  if (paperDisplay === "unknown") {
    return <PaperTradingToggleSkeleton />;
  }

  const isPaper = paperDisplay === "paper";

  const openConfirm = (nextPaper: boolean) => {
    if (nextPaper === isPaper) return;
    setTargetPaper(nextPaper);
    setConfirmVisible(true);
  };

  const closeConfirm = () => {
    setConfirmVisible(false);
    setTargetPaper(null);
  };

  const handleConfirm = () => {
    closeConfirm();
    void sendCommand({ command: "toggle_paper" });
  };

  const switchingToLive = targetPaper === false;
  const dialogTitle = switchingToLive ? "Switch to LIVE" : "Switch to PAPER";
  const dialogMessage = switchingToLive
    ? "Switch to live trading? Real money will be used."
    : "Switch to paper trading? Trades will be simulated with paper balance.";

  return (
    <>
      <ConfirmDialog
        visible={confirmVisible}
        title={dialogTitle}
        message={dialogMessage}
        confirmLabel={switchingToLive ? "LIVE" : "PAPER"}
        destructive={switchingToLive}
        onConfirm={handleConfirm}
        onCancel={closeConfirm}
      />
      <View style={styles.row}>
        <View style={styles.labelBlock}>
          <Text style={styles.label}>PAPER TRADING</Text>
          {isPaper && paperBalance != null ? (
            <Text style={styles.balanceMeta}>
              Balance ${Number(paperBalance).toFixed(0)}
            </Text>
          ) : null}
        </View>
        <ToggleSwitch
          value={isPaper}
          onValueChange={openConfirm}
          disabled={toggling}
          accessibilityLabel="PAPER TRADING"
        />
      </View>
    </>
  );
};

export default memo(PaperTradingToggle);

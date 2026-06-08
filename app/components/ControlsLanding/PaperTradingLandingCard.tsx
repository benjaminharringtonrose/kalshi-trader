import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useAppSelector } from "../../store/store";
import HapticPressable from "../HapticPressable/HapticPressable";
import { selectBotConfig, selectBotRisk, selectBotStatus } from "../../store/selectors";
import { isPaperTradingEffective } from "../../utils/paperTrading";
import { resolvePaperTradingDisplay } from "../../utils/resolvePaperTradingDisplay";
import { theme } from "../../utils/theme";
import {
  C_ACCENT,
  C_BORDER_STRONG,
  C_SURFACE_ELEVATED,
} from "../ControlsDashboard/constants";

type Props = {
  onPress: () => void;
};

const PaperTradingLandingCard: FC<Props> = ({ onPress }) => {
  const status = useAppSelector(selectBotStatus);
  const risk = useAppSelector(selectBotRisk);
  const cfg = useAppSelector(selectBotConfig);
  const paperDisplay = resolvePaperTradingDisplay(status, cfg);
  const isPaper = isPaperTradingEffective(status, cfg);
  const paperBalance = status?.paperBalance ?? risk?.paperBalance ?? null;

  const subtitle =
    paperDisplay === "unknown"
      ? "Simulated trades — tap to configure"
      : isPaper
        ? paperBalance != null
          ? `Active · $${Number(paperBalance).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : "Active — tap to fund account"
        : "Currently on live — switch or fund paper balance";

  return (
    <HapticPressable
      style={styles.card}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Paper trading settings"
    >
      <LinearGradient
        colors={["rgba(34, 197, 94, 0.28)", "rgba(16, 185, 129, 0.1)"]}
        style={styles.iconCircle}
      >
        <Ionicons name="wallet-outline" size={22} color="#4ade80" />
      </LinearGradient>
      <View style={styles.textCol}>
        <Text style={styles.kicker}>PAPER</Text>
        <Text style={styles.title}>Paper trading</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.textSlate500} />
    </HapticPressable>
  );
};

export default memo(PaperTradingLandingCard);

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    backgroundColor: C_SURFACE_ELEVATED,
    padding: 14,
    marginBottom: 20,
    gap: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(74, 222, 128, 0.35)",
  },
  textCol: {
    flex: 1,
    minWidth: 0,
  },
  kicker: {
    color: "#4ade80",
    fontSize: 9,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  title: {
    color: theme.controlLightSurface,
    fontSize: 15,
    fontWeight: "800",
    fontFamily: "monospace",
    marginBottom: 4,
  },
  subtitle: {
    color: theme.textSlate500,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 16,
  },
});

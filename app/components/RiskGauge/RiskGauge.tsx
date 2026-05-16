import React, { memo, type FC } from "react";
import { View, Text } from "react-native";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotPersistedKalshiBalance,
  selectBotRisk,
  selectBotStatus,
} from "../../store/selectors";
import { theme } from "../../utils/theme";
import GaugeBar from "./GaugeBar";
import { styles } from "./styles";

const RiskGauge: FC = () => {
  const risk = useSelector(selectBotRisk);
  const persistedKalshiBalance = useSelector(selectBotPersistedKalshiBalance);
  const cfg = useSelector(selectBotConfig);
  const status = useSelector(selectBotStatus);
  const isPaper =
    typeof status?.paperTradeOverride === "boolean"
      ? status.paperTradeOverride
      : (cfg?.paperTrade ?? true);
  const displayKalshiBalance =
    risk?.kalshiBalance ?? (!isPaper ? persistedKalshiBalance : null);

  if (!risk) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>RISK</Text>
        {displayKalshiBalance != null && (
          <Text style={styles.balance}>
            Kalshi Balance: ${displayKalshiBalance.toFixed(2)}
          </Text>
        )}
        <Text style={styles.placeholder}>Waiting for data...</Text>
      </View>
    );
  }

  const netColor = risk.dailyNetRealizedPnl >= 0 ? theme.success : theme.error;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>RISK</Text>
      {displayKalshiBalance != null && (
        <Text style={styles.balance}>
          Kalshi Balance: ${displayKalshiBalance.toFixed(2)}
        </Text>
      )}
      <Text style={[styles.netPnl, { color: netColor }]}>
        Net today: ${risk.dailyNetRealizedPnl.toFixed(2)}
      </Text>
      <GaugeBar
        label="Loss"
        value={risk.dailyLossUsed}
        max={risk.dailyLossLimit}
      />
      <GaugeBar
        label="Open"
        value={risk.openPositions}
        max={risk.maxOpenPositions}
      />
      <GaugeBar
        label="Capital"
        value={risk.capitalDeployed}
        max={risk.totalCapitalLimit}
      />
    </View>
  );
};

export default memo(RiskGauge);

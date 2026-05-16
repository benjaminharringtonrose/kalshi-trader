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
import { isPaperTradingEffective } from "../../utils/paperTrading";
import GaugeBar from "./GaugeBar";
import RiskGaugeSkeleton from "./RiskGaugeSkeleton";
import { styles } from "./styles";

const RiskGauge: FC = () => {
  const risk = useSelector(selectBotRisk);
  const persistedKalshiBalance = useSelector(selectBotPersistedKalshiBalance);
  const cfg = useSelector(selectBotConfig);
  const status = useSelector(selectBotStatus);

  const isPaper = isPaperTradingEffective(status, cfg);

  const displayKalshiBalance =
    risk?.kalshiBalance ?? (!isPaper ? persistedKalshiBalance : null);

  return (
    <View style={styles.container}>
      {!risk ? (
        <RiskGaugeSkeleton embedded />
      ) : (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Risk</Text>
          </View>
          {displayKalshiBalance != null && (
            <Text style={styles.balance}>
              Kalshi Balance: ${displayKalshiBalance.toFixed(2)}
            </Text>
          )}
          <Text
            style={[
              styles.netPnl,
              {
                color:
                  risk.dailyNetRealizedPnl >= 0
                    ? theme.success
                    : theme.error,
              },
            ]}
          >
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
        </>
      )}
    </View>
  );
};

export default memo(RiskGauge);

import React, { memo, type FC } from "react";
import { View, Text } from "react-native";
import { theme } from "../../utils/theme";
import { GAUGE_CRITICAL_FRACTION, GAUGE_WARNING_FRACTION } from "./constants";
import { styles } from "./styles";

type GaugeBarProps = {
  label: string;
  value: number;
  max: number;
};

const GaugeBar: FC<GaugeBarProps> = ({ label, value, max }) => {
  const pct = max > 0 ? Math.min(value / max, 1) : 0;
  const color =
    pct >= GAUGE_CRITICAL_FRACTION
      ? theme.error
      : pct >= GAUGE_WARNING_FRACTION
        ? theme.warning
        : theme.success;

  return (
    <View style={styles.gaugeRow}>
      <Text style={styles.gaugeLabel}>{label}</Text>
      <View style={styles.barBg}>
        <View
          style={[
            styles.barFill,
            { width: `${pct * 100}%`, backgroundColor: color },
          ]}
        />
      </View>
      <Text style={styles.gaugeValue}>
        {typeof value === "number" ? value.toFixed(0) : value}/{max}
      </Text>
    </View>
  );
};

export default memo(GaugeBar);

import React, { memo, type FC } from "react";
import { View, Text, ScrollView } from "react-native";
import { useSelector } from "react-redux";
import { selectAlerts } from "../../store/selectors";
import { theme } from "../../lib/theme";
import { ALERT_DISPLAY_LIMIT, SEVERITY_COLOR } from "./constants";
import { styles } from "./styles";

const AlertFeed: FC = () => {
  const alerts = useSelector(selectAlerts);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>ALERTS ({alerts.length})</Text>
      <ScrollView style={styles.scrollArea}>
        {alerts.slice(0, ALERT_DISPLAY_LIMIT).map((a) => (
          <View key={a.id} style={styles.alertRow}>
            <View
              style={[
                styles.dot,
                {
                  backgroundColor:
                    SEVERITY_COLOR[a.severity] ?? theme.textSubtle,
                },
              ]}
            />
            <Text style={styles.timestamp}>
              {new Date(a.timestamp).toLocaleTimeString()}
            </Text>
            <Text style={styles.message} numberOfLines={3}>
              {a.message}
            </Text>
          </View>
        ))}
        {alerts.length === 0 && (
          <Text style={styles.empty}>No alerts</Text>
        )}
      </ScrollView>
    </View>
  );
};

export default memo(AlertFeed);

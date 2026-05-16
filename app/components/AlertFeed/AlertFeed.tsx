import React, { memo, useMemo, type FC } from "react";
import { View, Text, ScrollView } from "react-native";
import { useSelector } from "react-redux";
import type { Alert } from "../../utils/types";
import { selectAlerts } from "../../store/selectors";
import {
  ALERT_DISPLAY_LIMIT,
  ALERT_SEVERITY_LABEL,
  SEVERITY_COLOR,
} from "./constants";
import { styles } from "./styles";

const AlertFeed: FC = () => {
  const alerts = useSelector(selectAlerts);

  const visible = useMemo(
    () => alerts.slice(0, ALERT_DISPLAY_LIMIT),
    [alerts],
  );

  const countLabel =
    alerts.length > ALERT_DISPLAY_LIMIT
      ? `${ALERT_DISPLAY_LIMIT}+`
      : String(alerts.length);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Alerts</Text>
      </View>

      <View style={styles.sectionBlock}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionLabel}>Latest</Text>
          <View style={styles.countPill}>
            <Text style={styles.countPillText}>{countLabel}</Text>
          </View>
        </View>

        <View style={styles.listShell}>
          {visible.length > 0 ? (
            <ScrollView
              style={styles.listScroll}
              contentContainerStyle={styles.scrollContent}
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
            >
              {visible.map((a, idx) => {
                const last = idx === visible.length - 1;
                return (
                  <AlertRow key={a.id} alert={a} isLast={last} />
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.placeholderBlock}>
              <Text style={styles.placeholderText}>No alerts</Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
};

const AlertRow: FC<{ alert: Alert; isLast: boolean }> = memo(
  function AlertRow({ alert, isLast }) {
    const tone = SEVERITY_COLOR[alert.severity];
    const label = ALERT_SEVERITY_LABEL[alert.severity];

    return (
      <View style={[styles.alertRow, isLast && styles.alertRowLast]}>
        <View style={styles.railSlot}>
          <View
            style={[styles.severityRail, { backgroundColor: tone }]}
          />
        </View>

        <View style={styles.alertBody}>
          <View style={styles.metaRow}>
            <View style={styles.severityBadge}>
              <Text style={[styles.severityBadgeText, { color: tone }]}>
                {label}
              </Text>
            </View>
            <Text style={styles.timestamp}>
              {new Date(alert.timestamp).toLocaleTimeString()}
            </Text>
          </View>
          <Text style={styles.message} numberOfLines={4}>
            {alert.message}
          </Text>
        </View>
      </View>
    );
  },
);

export default memo(AlertFeed);

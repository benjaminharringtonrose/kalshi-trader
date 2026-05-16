import React, { FC, memo } from "react";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import { useSelector } from "react-redux";
import { selectScannedMarkets, selectSignals } from "../../store/selectors";
import { theme } from "../../utils/theme";
import { legLabel } from "./utils";

const SignalFeed: FC = () => {
  const signals = useSelector(selectSignals);
  const scanned = useSelector(selectScannedMarkets);

  const sortedScanned = [...scanned].sort((a, b) => {
    if (a.hasSignal !== b.hasSignal) return a.hasSignal ? -1 : 1;
    return b.edgePct - a.edgePct;
  });

  return (
    <View style={styles.container}>
      <Text style={styles.title}>SIGNAL FEED</Text>

      {signals.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>ACTIVE SIGNALS</Text>
          <ScrollView style={styles.scrollArea}>
            {[...signals]
              .reverse()
              .slice(0, 10)
              .map((s, i) => (
                <View key={`${s.ticker}-${i}`} style={styles.signalRow}>
                  <View style={styles.signalLeft}>
                    {s.strategy && (
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>{s.strategy}</Text>
                      </View>
                    )}
                    <Text style={styles.legText}>{legLabel(s.side)}</Text>
                    <Text style={styles.tickerText} numberOfLines={1}>
                      {s.ticker}
                    </Text>
                  </View>
                  <Text style={styles.edgeText}>{s.edgePct.toFixed(1)}%</Text>
                </View>
              ))}
          </ScrollView>
        </>
      )}

      <Text style={[styles.sectionTitle, { marginTop: 8 }]}>
        SCANNED ({sortedScanned.length})
      </Text>
      <ScrollView style={styles.scrollArea}>
        {sortedScanned.slice(0, 20).map((m) => (
          <View key={m.ticker} style={styles.scannedRow}>
            <Text
              style={[
                styles.scannedTicker,
                m.hasSignal && styles.signalHighlight,
              ]}
              numberOfLines={1}
            >
              {m.ticker}
            </Text>
            <Text style={styles.scannedDetail}>
              {m.edgePct > 0 ? `${m.edgePct.toFixed(1)}%` : "--"}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
};

export default memo(SignalFeed);

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.panel,
    padding: 12,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.border,
    maxHeight: 320,
  },
  title: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 8,
    fontFamily: "monospace",
  },
  sectionTitle: {
    color: theme.textSubtle,
    fontSize: 10,
    fontWeight: "600",
    marginBottom: 4,
    fontFamily: "monospace",
  },
  scrollArea: {
    maxHeight: 120,
  },
  signalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 3,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  signalLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  badge: {
    backgroundColor: theme.accentMutedBg,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
  },
  badgeText: {
    color: theme.accent,
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  legText: {
    color: theme.textSecondary,
    fontSize: 11,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  tickerText: {
    color: theme.textMuted,
    fontSize: 11,
    flex: 1,
    fontFamily: "monospace",
  },
  edgeText: {
    color: theme.success,
    fontSize: 11,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  scannedRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 2,
  },
  scannedTicker: {
    color: theme.textSubtle,
    fontSize: 10,
    flex: 1,
    fontFamily: "monospace",
  },
  signalHighlight: {
    color: theme.success,
    fontWeight: "600",
  },
  scannedDetail: {
    color: theme.textSubtle,
    fontSize: 10,
    fontFamily: "monospace",
  },
});

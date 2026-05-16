import React, { FC, memo, useMemo } from "react";
import { View, Text, ScrollView } from "react-native";
import { useSelector } from "react-redux";
import { selectScannedMarkets, selectSignals } from "../../store/selectors";
import { legLabel } from "./utils";
import { styles } from "./styles";

const ACTIVE_LIMIT = 10;
const SCANNED_LIMIT = 20;

function signalRowKey(s: { ticker: string; detectedAt: string }, i: number) {
  return `${s.ticker}-${s.detectedAt}-${i}`;
}

const SignalFeed: FC = () => {
  const signals = useSelector(selectSignals);
  const scanned = useSelector(selectScannedMarkets);

  const sortedScanned = useMemo(
    () =>
      [...scanned].sort((a, b) => {
        if (a.hasSignal !== b.hasSignal) return a.hasSignal ? -1 : 1;
        return b.edgePct - a.edgePct;
      }),
    [scanned],
  );

  const activeSignals = useMemo(
    () => [...signals].reverse().slice(0, ACTIVE_LIMIT),
    [signals],
  );

  const visibleScanned = useMemo(
    () => sortedScanned.slice(0, SCANNED_LIMIT),
    [sortedScanned],
  );

  const activeCountLabel =
    signals.length > ACTIVE_LIMIT ? `${ACTIVE_LIMIT}+` : String(signals.length);
  const scannedCountLabel =
    sortedScanned.length > SCANNED_LIMIT
      ? `${SCANNED_LIMIT}+`
      : String(sortedScanned.length);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Signal feed</Text>
      </View>

      <View style={styles.sectionBlock}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionLabel}>Active</Text>
          {signals.length > 0 ? (
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>{activeCountLabel}</Text>
            </View>
          ) : (
            <Text style={styles.sectionHint}>Idle</Text>
          )}
        </View>

        <View style={styles.listShell}>
          {activeSignals.length > 0 ? (
            <ScrollView
              style={styles.listScroll}
              contentContainerStyle={styles.scrollContent}
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
            >
              {activeSignals.map((s, i) => {
                const isLast = i === activeSignals.length - 1;
                return (
                  <View
                    key={signalRowKey(s, i)}
                    style={[styles.signalRow, isLast && styles.signalRowLast]}
                  >
                    <View style={styles.signalLeft}>
                      {s.strategy ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText} numberOfLines={1}>
                            {s.strategy}
                          </Text>
                        </View>
                      ) : null}
                      <View style={styles.legPill}>
                        <Text style={styles.legText}>{legLabel(s.side)}</Text>
                      </View>
                      <Text style={styles.tickerText} numberOfLines={1}>
                        {s.ticker}
                      </Text>
                    </View>
                    <View style={styles.edgePill}>
                      <Text style={styles.edgeText}>
                        {s.edgePct.toFixed(1)}%
                      </Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.placeholderBlock}>
              <Text style={styles.placeholderText}>No live signals</Text>
            </View>
          )}
        </View>
      </View>

      <View style={[styles.sectionBlock, styles.sectionBlockSpaced]}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionLabel}>Scanned</Text>
          <View style={styles.countPill}>
            <Text style={styles.countPillText}>{scannedCountLabel}</Text>
          </View>
        </View>

        <View style={styles.listShell}>
          {visibleScanned.length > 0 ? (
            <ScrollView
              style={styles.listScroll}
              contentContainerStyle={styles.scrollContent}
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
            >
              {visibleScanned.map((m, i) => {
                const isLast = i === visibleScanned.length - 1;
                return (
                  <View
                    key={m.ticker}
                    style={[
                      styles.scannedRow,
                      isLast && styles.scannedRowLast,
                    ]}
                  >
                    <View style={styles.railSlot}>
                      {m.hasSignal ? (
                        <View style={styles.signalRail} />
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.scannedTicker,
                        m.hasSignal && styles.scannedTickerActive,
                      ]}
                      numberOfLines={1}
                    >
                      {m.ticker}
                    </Text>
                    <Text
                      style={[
                        styles.scannedDetail,
                        m.hasSignal && styles.scannedDetailActive,
                      ]}
                    >
                      {m.edgePct > 0 ? `${m.edgePct.toFixed(1)}%` : "—"}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.placeholderBlock}>
              <Text style={styles.placeholderText}>Nothing scanned yet</Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
};

export default memo(SignalFeed);

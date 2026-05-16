import React, { memo, type FC } from "react";
import { View, StyleSheet, useWindowDimensions } from "react-native";
import { theme } from "../../utils/theme";
import { COMPACT_STATS_MAX_WIDTH } from "./constants";
import { styles as panelStyles } from "./styles";

/** Placeholder blocks matching `StatsPanel` layout while trade data is hydrating. */
const StatsPanelSkeleton: FC = () => {
  const { width } = useWindowDimensions();
  const compactStats = width < COMPACT_STATS_MAX_WIDTH;

  return (
    <View style={panelStyles.container}>
      <View style={styles.titleShimmer} />
      <View style={[panelStyles.card, compactStats && panelStyles.cardCompact]}>
        <View
          style={[
            panelStyles.statsRow,
            compactStats && panelStyles.statsRowCompact,
          ]}
        >
          {[0, 1, 2, 3].map((key) => (
            <View key={key} style={panelStyles.stat}>
              <View
                style={[
                  styles.valueBlock,
                  compactStats && styles.valueBlockCompact,
                ]}
              />
              <View
                style={[
                  styles.labelBlock,
                  compactStats && styles.labelBlockCompact,
                ]}
              />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
};

export default memo(StatsPanelSkeleton);

const styles = StyleSheet.create({
  titleShimmer: {
    width: 56,
    height: 11,
    borderRadius: 4,
    backgroundColor: theme.progressTrack,
    marginBottom: 8,
    opacity: 0.85,
  },
  valueBlock: {
    width: "72%",
    maxWidth: 68,
    height: 13,
    borderRadius: 4,
    backgroundColor: theme.chartRule,
    opacity: 0.55,
    marginBottom: 6,
  },
  valueBlockCompact: {
    height: 11,
    maxWidth: 56,
    marginBottom: 4,
  },
  labelBlock: {
    width: "85%",
    maxWidth: 56,
    height: 9,
    borderRadius: 3,
    backgroundColor: theme.progressTrack,
    opacity: 0.45,
  },
  labelBlockCompact: {
    height: 8,
    maxWidth: 48,
  },
});

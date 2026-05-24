import React, { memo, type FC } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Skeleton from "../Skeleton/Skeleton";
import SkeletonPanelFade from "../Skeleton/SkeletonPanelFade";
import { COMPACT_STATS_MAX_WIDTH } from "./constants";
import { styles } from "./styles";

const riskSk = StyleSheet.create({
  balanceSkel: {
    width: "88%",
    maxWidth: 220,
    height: 18,
    marginBottom: 6,
    alignSelf: "flex-start",
  },
  netSkel: {
    width: "75%",
    maxWidth: 190,
    height: 17,
    marginBottom: 10,
    alignSelf: "flex-start",
  },
  gaugeLabelBox: {
    width: 50,
    height: 11,
    flexShrink: 0,
  },
  gaugeBar: {
    flex: 1,
    minWidth: 0,
    height: 8,
  },
  gaugeValueBox: {
    width: 60,
    height: 11,
    flexShrink: 0,
  },
});

const StatColumnSkeleton = ({ compact }: { compact: boolean }) => (
  <View style={styles.stat}>
    <Skeleton
      borderRadius={4}
      style={{
        alignSelf: "center",
        width: "74%",
        maxWidth: compact ? 62 : 70,
        height: compact ? 12 : 14,
        marginBottom: compact ? 4 : 5,
      }}
    />
    <Skeleton
      borderRadius={3}
      style={{
        alignSelf: "center",
        width: "88%",
        maxWidth: compact ? 70 : 80,
        height: compact ? 8 : 9,
      }}
    />
  </View>
);

export type OverviewPanelSkeletonProps = {
  riskLoading?: boolean;
  statsLoading?: boolean;
};

const OverviewPanelSkeleton: FC<OverviewPanelSkeletonProps> = ({
  riskLoading = true,
  statsLoading = true,
}) => {
  const { width } = useWindowDimensions();
  const compactStats = width < COMPACT_STATS_MAX_WIDTH;

  return (
    <SkeletonPanelFade>
      {riskLoading ? (
        <>
          <Skeleton borderRadius={4} style={riskSk.balanceSkel} />
          <Skeleton borderRadius={4} style={riskSk.netSkel} />
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.gaugeRow}>
              <Skeleton borderRadius={2} style={riskSk.gaugeLabelBox} />
              <Skeleton borderRadius={4} style={riskSk.gaugeBar} />
              <Skeleton borderRadius={2} style={riskSk.gaugeValueBox} />
            </View>
          ))}
        </>
      ) : null}
      {statsLoading ? (
        <View
          style={[
            styles.statsCard,
            compactStats && styles.statsCardCompact,
            !riskLoading && { marginTop: 0 },
          ]}
        >
          <View
            style={[
              styles.statsRow,
              compactStats && styles.statsRowCompact,
            ]}
          >
            {[0, 1, 2, 3].map((key) => (
              <StatColumnSkeleton key={key} compact={compactStats} />
            ))}
          </View>
        </View>
      ) : null}
    </SkeletonPanelFade>
  );
};

export default memo(OverviewPanelSkeleton);

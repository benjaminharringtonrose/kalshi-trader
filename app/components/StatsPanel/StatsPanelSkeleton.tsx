import React, { memo, type FC } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Skeleton from "../Skeleton/Skeleton";
import SkeletonPanelFade from "../Skeleton/SkeletonPanelFade";
import { COMPACT_STATS_MAX_WIDTH } from "./constants";
import { styles as panelStyles } from "./styles";

const titleSkel = StyleSheet.create({
  base: {
    alignSelf: "flex-start",
    borderRadius: 3,
    width: 92,
    height: 11,
  },
  compact: {
    width: 82,
    height: 10,
  },
});

const StatColumnSkeleton = ({
  compact,
}: {
  compact: boolean;
}) => (
  <View style={panelStyles.stat}>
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

/** Mirrors `StatsPanel` section header + card + stats row stripe layout while trades hydrate. */
const StatsPanelSkeleton: FC = () => {
  const { width } = useWindowDimensions();
  const compactStats = width < COMPACT_STATS_MAX_WIDTH;

  return (
    <SkeletonPanelFade>
      <View style={panelStyles.sectionHeader}>
        <Skeleton borderRadius={3} style={[titleSkel.base, compactStats && titleSkel.compact]} />
      </View>
      <View style={[panelStyles.card, compactStats && panelStyles.cardCompact]}>
        <View
          style={[
            panelStyles.statsRow,
            compactStats && panelStyles.statsRowCompact,
          ]}
        >
          {[0, 1, 2, 3].map((key) => (
            <StatColumnSkeleton key={key} compact={compactStats} />
          ))}
        </View>
      </View>
    </SkeletonPanelFade>
  );
};

export default memo(StatsPanelSkeleton);

import React, { memo, type FC } from "react";
import { View, useWindowDimensions } from "react-native";
import Skeleton from "../Skeleton/Skeleton";
import SkeletonPanelFade from "../Skeleton/SkeletonPanelFade";
import { COMPACT_STATS_MAX_WIDTH } from "./constants";
import { styles as panelStyles } from "./styles";

/** Placeholder matching `StatsPanel` layout while trade data is hydrating. */
const StatsPanelSkeleton: FC = () => {
  const { width } = useWindowDimensions();
  const compactStats = width < COMPACT_STATS_MAX_WIDTH;

  return (
    <SkeletonPanelFade>
      <Skeleton
        borderRadius={4}
        style={{ width: 56, height: 11, marginBottom: 8, alignSelf: "flex-start" }}
      />
      <View style={[panelStyles.card, compactStats && panelStyles.cardCompact]}>
        <View
          style={[
            panelStyles.statsRow,
            compactStats && panelStyles.statsRowCompact,
          ]}
        >
          {[0, 1, 2, 3].map((key) => (
            <View key={key} style={panelStyles.stat}>
              <Skeleton
                borderRadius={4}
                style={[
                  {
                    width: "72%",
                    maxWidth: 68,
                    height: 13,
                    marginBottom: 6,
                  },
                  compactStats && {
                    height: 11,
                    maxWidth: 56,
                    marginBottom: 4,
                  },
                ]}
              />
              <Skeleton
                borderRadius={3}
                style={[
                  {
                    width: "85%",
                    maxWidth: 56,
                    height: 9,
                  },
                  compactStats && {
                    height: 8,
                    maxWidth: 48,
                  },
                ]}
              />
            </View>
          ))}
        </View>
      </View>
    </SkeletonPanelFade>
  );
};

export default memo(StatsPanelSkeleton);

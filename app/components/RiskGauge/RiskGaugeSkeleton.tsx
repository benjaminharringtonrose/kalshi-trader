import React, { memo, type FC } from "react";
import { View, StyleSheet } from "react-native";
import Skeleton from "../Skeleton/Skeleton";
import SkeletonPanelFade from "../Skeleton/SkeletonPanelFade";
import { styles as rgStyles } from "./styles";

export type RiskGaugeSkeletonProps = {
  /** When false, renders the panel chrome (`RiskGauge` uses `embedded` while loading). */
  embedded?: boolean;
};

const sk = StyleSheet.create({
  titleSkel: {
    width: 48,
    height: 13,
    marginBottom: 8,
  },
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

function SkeletonBody() {
  return (
    <>
      <Skeleton borderRadius={3} style={sk.titleSkel} />
      <Skeleton borderRadius={4} style={sk.balanceSkel} />
      <Skeleton borderRadius={4} style={sk.netSkel} />
      {[0, 1, 2].map((i) => (
        <View key={i} style={rgStyles.gaugeRow}>
          <Skeleton borderRadius={2} style={sk.gaugeLabelBox} />
          <Skeleton borderRadius={4} style={sk.gaugeBar} />
          <Skeleton borderRadius={2} style={sk.gaugeValueBox} />
        </View>
      ))}
    </>
  );
}

const RiskGaugeSkeleton: FC<RiskGaugeSkeletonProps> = ({ embedded = false }) =>
  embedded ? (
    <SkeletonPanelFade>
      <SkeletonBody />
    </SkeletonPanelFade>
  ) : (
    <SkeletonPanelFade style={rgStyles.container}>
      <SkeletonBody />
    </SkeletonPanelFade>
  );

export default memo(RiskGaugeSkeleton);

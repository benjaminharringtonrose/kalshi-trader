import React, { memo, type FC, type ReactNode } from "react";
import { View, StyleSheet } from "react-native";
import Skeleton from "../Skeleton/Skeleton";
import SkeletonPanelFade from "../Skeleton/SkeletonPanelFade";
import { theme } from "../../utils/theme";
import { dashboardPanelContainer } from "../../constants/dashboardChrome";
import {
  CHART_HEIGHT,
  PNL_POINTER_SLOT_HEIGHT,
  PNL_POINTER_SLOT_MARGIN_BOTTOM,
  TIME_RANGES,
  Y_AXIS_WIDTH,
} from "./constants";

/** X-axis strip + gifted-charts framing — slightly taller than nominal chart body. */
const PLOT_BAND_HEIGHT = CHART_HEIGHT + 18;

export type PnlChartSkeletonProps = {
  /** When true, omit outer card (parent `PnlChart` already provides panel + `onLayout`). */
  embedded?: boolean;
};

/** Placeholder matching P&L header, range chips, y-axis gutter + chart while trades hydrate. */
const PnlChartSkeleton: FC<PnlChartSkeletonProps> = ({ embedded = false }) => {
  const body: ReactNode = (
    <>
      <View style={styles.headerRow}>
        <Skeleton borderRadius={3} style={styles.titleSkel} />
        <Skeleton borderRadius={4} style={styles.refreshSkel} />
      </View>
      <View style={styles.rangeRow}>
        {TIME_RANGES.map((r) => (
          <Skeleton key={r.key} borderRadius={4} style={styles.rangeSkel} />
        ))}
      </View>
      <View style={styles.pointerSlot}>
        {/* <Skeleton
          borderRadius={theme.radiusCard}
          style={styles.pointerPillSkel}
        /> */}
      </View>
      <View style={styles.chartRow}>
        <Skeleton
          borderRadius={4}
          style={[
            styles.yAxisSkel,
            { width: Y_AXIS_WIDTH, height: PLOT_BAND_HEIGHT },
          ]}
        />
        {/* <Skeleton
          borderRadius={6}
          style={[styles.plotSkel, { height: PLOT_BAND_HEIGHT }]}
        /> */}
      </View>
    </>
  );

  if (embedded) {
    return <SkeletonPanelFade>{body}</SkeletonPanelFade>;
  }

  return <SkeletonPanelFade style={styles.container}>{body}</SkeletonPanelFade>;
};

export default memo(PnlChartSkeleton);

const styles = StyleSheet.create({
  container: {
    ...dashboardPanelContainer,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    gap: 8,
  },
  titleSkel: {
    flex: 1,
    minWidth: 0,
    height: 14,
    marginRight: 8,
  },
  refreshSkel: {
    width: 34,
    height: 26,
    flexShrink: 0,
  },
  rangeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  rangeSkel: {
    width: 38,
    height: 26,
  },
  pointerSlot: {
    height: PNL_POINTER_SLOT_HEIGHT,
    justifyContent: "center",
    marginBottom: PNL_POINTER_SLOT_MARGIN_BOTTOM,
    overflow: "visible",
  },
  pointerPillSkel: {
    alignSelf: "flex-start",
    width: "72%",
    maxWidth: 280,
    height: PNL_POINTER_SLOT_HEIGHT - StyleSheet.hairlineWidth * 2,
  },
  chartRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 10,
  },
  yAxisSkel: {
    flexShrink: 0,
  },
  plotSkel: {
    flex: 1,
    minWidth: 0,
  },
});

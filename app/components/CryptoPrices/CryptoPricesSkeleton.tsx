import React, { memo, useMemo, type FC } from "react";
import { View, StyleSheet } from "react-native";
import Skeleton from "../Skeleton/Skeleton";
import SkeletonPanelFade from "../Skeleton/SkeletonPanelFade";
import { theme } from "../../utils/theme";
import { dashboardPanelHeaderRow } from "../../constants/dashboardChrome";
import { priceTileChrome } from "./styles";
import { chunkIntoRows } from "./utils";

export type CryptoPricesSkeletonProps = {
  columns: number;
  /** Number of price tiles to mirror (`visibleProducts.length`). */
  tileCount: number;
};

/** Placeholder grid matching `CryptoPrices` chrome while ticker data hydrates. */
const CryptoPricesSkeleton: FC<CryptoPricesSkeletonProps> = ({
  columns,
  tileCount,
}) => {
  const rows = useMemo(() => {
    const n = Math.max(1, tileCount);
    const keys = Array.from({ length: n }, (_, i) => i);
    return chunkIntoRows(keys, columns);
  }, [tileCount, columns]);

  return (
    <SkeletonPanelFade style={styles.fadeRoot}>
      <View style={styles.header}>
        <Skeleton borderRadius={3} style={styles.headerTitleSkel} />
        <View style={styles.statusPlaceholder}>
          <Skeleton borderRadius={4} style={styles.statusDotSkel} />
          <Skeleton borderRadius={999} style={styles.statusLabelSkel} />
        </View>
      </View>

      <View style={styles.grid}>
        {rows.map((row, ri) => (
          <View key={`sk-row-${ri}`} style={styles.row}>
            {row.map((k) => (
              <View key={k} style={styles.cell}>
                <PriceCardSkeletonBlock />
              </View>
            ))}
            {row.length < columns &&
              Array.from({ length: columns - row.length }).map((_, j) => (
                <View key={`pad-${j}`} style={styles.cell} />
              ))}
          </View>
        ))}
      </View>
    </SkeletonPanelFade>
  );
};

function PriceCardSkeletonBlock() {
  return (
    <View style={priceTileChrome.surface}>
      <View style={styles.symbolRowPlaceholder}>
        <Skeleton borderRadius={3} style={styles.symbolSkel} />
      </View>
      <Skeleton borderRadius={4} style={styles.priceLineSkel} />
      <Skeleton borderRadius={3} style={styles.changeLineSkel} />
      <View style={styles.metricsDivider} />
      <Skeleton borderRadius={2} style={styles.detailLineSkel} />
      <Skeleton borderRadius={2} style={styles.detailLineSkelShort} />
    </View>
  );
}

const styles = StyleSheet.create({
  /** Reanimated exiting can collapse an unstyled wrapper and nudge sibling layout — pin width. */
  fadeRoot: {
    width: "100%",
    alignSelf: "stretch",
  },
  header: {
    ...dashboardPanelHeaderRow,
    marginBottom: 8,
    paddingBottom: 6,
  },
  headerTitleSkel: {
    width: 94,
    height: 10,
  },
  statusPlaceholder: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  statusDotSkel: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  statusLabelSkel: {
    width: 74,
    height: 17,
  },
  grid: {
    gap: 7,
    width: "100%",
  },
  row: {
    flexDirection: "row",
    gap: 7,
  },
  cell: {
    flex: 1,
  },
  symbolRowPlaceholder: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 5,
  },
  symbolSkel: {
    width: 38,
    height: 11,
    flexShrink: 0,
  },
  priceLineSkel: {
    width: "92%",
    maxWidth: 138,
    height: 14,
    marginBottom: 2,
  },
  changeLineSkel: {
    width: "72%",
    maxWidth: 118,
    height: 10,
  },
  metricsDivider: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.borderDivider,
    marginBottom: 4,
  },
  detailLineSkel: {
    width: "100%",
    height: 9,
  },
  detailLineSkelShort: {
    width: "88%",
    height: 9,
    marginTop: 4,
  },
});

export default memo(CryptoPricesSkeleton);

import React, { memo, useMemo, type FC } from "react";
import { View, StyleSheet } from "react-native";
import Skeleton from "../Skeleton/Skeleton";
import SkeletonPanelFade from "../Skeleton/SkeletonPanelFade";
import { theme } from "../../utils/theme";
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
          <Skeleton borderRadius={3} style={styles.statusLabelSkel} />
        </View>
      </View>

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
    </SkeletonPanelFade>
  );
};

function PriceCardSkeletonBlock() {
  return (
    <View style={styles.priceCardChrome}>
      <View style={styles.symbolRowPlaceholder}>
        <Skeleton borderRadius={3} style={styles.symbolSkel} />
      </View>
      <Skeleton borderRadius={4} style={styles.priceLineSkel} />
      <Skeleton borderRadius={3} style={styles.changeLineSkel} />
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
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  headerTitleSkel: {
    width: 96,
    height: 13,
  },
  statusPlaceholder: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  statusDotSkel: {
    width: 7,
    height: 7,
  },
  statusLabelSkel: {
    width: 72,
    height: 10,
  },
  row: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 8,
  },
  cell: {
    flex: 1,
  },
  priceCardChrome: {
    backgroundColor: theme.card,
    padding: 10,
    borderRadius: theme.radiusCard,
    borderWidth: 1,
    borderColor: theme.border,
    justifyContent: "flex-start",
  },
  symbolRowPlaceholder: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  symbolSkel: {
    width: 42,
    height: 13,
    flexShrink: 0,
  },
  priceLineSkel: {
    width: "92%",
    maxWidth: 140,
    height: 17,
    marginBottom: 4,
  },
  changeLineSkel: {
    width: "72%",
    maxWidth: 120,
    height: 13,
    marginBottom: 6,
  },
  detailLineSkel: {
    width: "100%",
    height: 10,
    marginTop: 4,
  },
  detailLineSkelShort: {
    width: "88%",
    height: 10,
    marginTop: 4,
  },
});

export default memo(CryptoPricesSkeleton);

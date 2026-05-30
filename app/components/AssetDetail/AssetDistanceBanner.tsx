import React, { memo, type FC } from "react";
import { View, Text, StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

export type AssetDistanceBannerProps = {
  distPct: number | null;
  strike: number | null;
  spotLabel: string | null;
};

const AssetDistanceBanner: FC<AssetDistanceBannerProps> = ({
  distPct,
  strike,
  spotLabel,
}) => {
  if (distPct === null && strike === null) return null;

  const up = distPct != null ? distPct >= 0 : true;
  const color = distPct != null ? (up ? theme.success : theme.error) : theme.textMuted;
  const fill =
    distPct != null
      ? Math.min(100, Math.max(8, Math.abs(distPct) * 12))
      : 0;

  return (
    <View style={styles.wrap}>
      <View style={styles.top}>
        <Text style={styles.label}>Distance from strike</Text>
        {distPct != null ? (
          <Text style={[styles.pct, { color }]}>
            {distPct >= 0 ? "+" : ""}
            {distPct.toFixed(2)}%
          </Text>
        ) : (
          <Text style={styles.pctMuted}>—</Text>
        )}
      </View>
      {distPct != null ? (
        <View style={styles.track}>
          <View
            style={[
              styles.fill,
              {
                width: `${fill}%`,
                backgroundColor: color,
                alignSelf: up ? "flex-start" : "flex-end",
              },
            ]}
          />
          <View style={styles.midTick} />
        </View>
      ) : null}
      {spotLabel != null && strike != null ? (
        <Text style={styles.foot}>
          Spot {spotLabel} · Strike reference active
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    marginBottom: 14,
    padding: 12,
    borderRadius: 10,
    backgroundColor: theme.cardInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.borderStrong,
    gap: 8,
  },
  top: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  label: {
    color: theme.textSubtle,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  pct: {
    fontSize: 20,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: -0.5,
  },
  pctMuted: {
    fontSize: 20,
    fontWeight: "700",
    fontFamily: "monospace",
    color: theme.textFaint,
  },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.chartAxis,
    overflow: "hidden",
    position: "relative",
  },
  fill: {
    position: "absolute",
    top: 0,
    bottom: 0,
    borderRadius: 2,
    opacity: 0.85,
  },
  midTick: {
    position: "absolute",
    left: "50%",
    marginLeft: -1,
    width: 2,
    top: 0,
    bottom: 0,
    backgroundColor: theme.borderStrong,
  },
  foot: {
    fontSize: 9,
    fontFamily: "monospace",
    color: theme.textFaint,
  },
});

export default memo(AssetDistanceBanner);

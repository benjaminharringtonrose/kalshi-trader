import React, { memo, type FC } from "react";
import { View, Text, StyleSheet, type ViewStyle } from "react-native";
import { theme } from "../../utils/theme";

/** Spot this far from strike (%) fills the bar from center to that edge. */
export const DISTANCE_BAR_FULL_PCT = 1;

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

  /** 0 at center → 50% of track width at ±DISTANCE_BAR_FULL_PCT (full half). */
  const halfFillPct =
    distPct != null
      ? Math.min(50, (Math.abs(distPct) / DISTANCE_BAR_FULL_PCT) * 50)
      : 0;
  const fillPosition: ViewStyle | null =
    distPct != null && distPct !== 0
      ? distPct > 0
        ? { left: "50%", width: `${halfFillPct}%` }
        : { left: `${50 - halfFillPct}%`, width: `${halfFillPct}%` }
      : null;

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
          {fillPosition ? (
            <View
              style={[
                styles.fill,
                fillPosition,
                { backgroundColor: color },
              ]}
            />
          ) : null}
          <View style={styles.midTick} />
        </View>
      ) : null}
      {spotLabel != null && strike != null ? (
        <Text style={styles.foot}>
          Spot {spotLabel} · strike at center · ±{DISTANCE_BAR_FULL_PCT}% = full bar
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
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.chartAxis,
    overflow: "hidden",
    position: "relative",
    marginTop: 2,
  },
  fill: {
    position: "absolute",
    top: 0,
    bottom: 0,
    borderRadius: 2,
    opacity: 0.9,
  },
  midTick: {
    position: "absolute",
    left: "50%",
    marginLeft: -1,
    width: 2,
    top: 0,
    bottom: 0,
    backgroundColor: theme.textSubtle,
    zIndex: 1,
  },
  foot: {
    fontSize: 9,
    fontFamily: "monospace",
    color: theme.textFaint,
  },
});

export default memo(AssetDistanceBanner);

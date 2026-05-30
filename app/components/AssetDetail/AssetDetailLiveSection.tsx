import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { theme } from "../../utils/theme";
import { formatKalshiTickerLabel } from "../../utils/formatKalshiTickerLabel";
import {
  dashboardPanelContainer,
  dashboardPanelHeaderRow,
  dashboardSectionTitleText,
} from "../../constants/dashboardChrome";
import {
  formatMomentum5m,
  formatPrice,
  rsiZone,
  rsiZoneColor,
} from "../LivePrices/utils";
import type { useAssetMarketLive } from "./useAssetMarketLive";

type LiveCtx = ReturnType<typeof useAssetMarketLive>;

interface AssetDetailLiveSectionProps {
  symbol: string;
  liveSpot: number | null;
  rsi: number | null;
  momentum5mPct: number | null;
  live: LiveCtx;
}

function Metric({
  label,
  value,
  valueStyle,
}: {
  label: string;
  value: string;
  valueStyle?: { color: string };
}) {
  return (
    <View style={styles.metricCell}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, valueStyle]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const AssetDetailLiveSection: FC<AssetDetailLiveSectionProps> = ({
  symbol,
  liveSpot,
  rsi,
  momentum5mPct,
  live,
}) => {
  const {
    primaryMarket,
    activeSignal,
    strike,
    distPct,
    minutesToCloseLabel,
    settled,
    prefixMarketCount,
  } = live;

  const distColor =
    distPct === null
      ? theme.textMuted
      : distPct >= 0
        ? theme.success
        : theme.error;
  const rsiStyle =
    rsi != null ? { color: rsiZoneColor(rsiZone(rsi)) } : undefined;

  if (!live.hasLiveContext && strike === null) {
    return (
      <View style={styles.panel}>
        <View style={styles.header}>
          <Text style={styles.title}>Live market</Text>
        </View>
        <Text style={styles.empty}>
          No active Kalshi market in scan for this asset. Open the bot scan or
          wait for the next interval.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>Live market</Text>
        {settled ? (
          <View style={styles.settledPill}>
            <Text style={styles.settledText}>SETTLED</Text>
          </View>
        ) : minutesToCloseLabel ? (
          <Text style={styles.closesIn}>Closes in {minutesToCloseLabel}</Text>
        ) : null}
      </View>

      {primaryMarket ? (
        <Text style={styles.marketTicker} numberOfLines={2}>
          {formatKalshiTickerLabel(primaryMarket.ticker)}
        </Text>
      ) : activeSignal ? (
        <Text style={styles.marketTicker} numberOfLines={2}>
          {formatKalshiTickerLabel(activeSignal.ticker)}
        </Text>
      ) : null}

      <View style={styles.metricsGrid}>
        <Metric
          label="Spot"
          value={
            liveSpot != null ? `$${formatPrice(liveSpot, symbol)}` : "—"
          }
        />
        <Metric
          label="Strike"
          value={
            strike != null ? `$${formatPrice(strike, symbol)}` : "—"
          }
        />
        <Metric
          label="From strike"
          value={
            distPct !== null
              ? `${distPct >= 0 ? "+" : ""}${distPct.toFixed(2)}%`
              : "—"
          }
          valueStyle={{ color: distColor }}
        />
        <Metric
          label="RSI"
          value={rsi != null ? rsiZone(rsi) : "—"}
          valueStyle={rsiStyle}
        />
        <Metric
          label="5m mom"
          value={
            momentum5mPct != null
              ? formatMomentum5m(momentum5mPct)
              : "—"
          }
        />
        {primaryMarket ? (
          <>
            <Metric
              label="Edge"
              value={`${primaryMarket.edgePct.toFixed(1)}%`}
            />
            <Metric
              label="YES ask"
              value={`${(primaryMarket.impliedYesAsk * 100).toFixed(0)}¢`}
            />
            <Metric
              label="NO ask"
              value={`${(primaryMarket.impliedNoAsk * 100).toFixed(0)}¢`}
            />
          </>
        ) : null}
        {activeSignal ? (
          <Metric
            label="Signal"
            value={`${activeSignal.side?.toUpperCase() ?? "—"} · ${activeSignal.edgePct.toFixed(1)}%`}
            valueStyle={{ color: theme.accent }}
          />
        ) : (
          <Metric
            label="Scanned"
            value={`${prefixMarketCount} market${prefixMarketCount === 1 ? "" : "s"}`}
          />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  panel: {
    ...dashboardPanelContainer,
  },
  header: {
    ...dashboardPanelHeaderRow,
    marginBottom: 6,
    paddingBottom: 4,
  },
  title: {
    ...dashboardSectionTitleText,
  },
  closesIn: {
    color: theme.textMuted,
    fontSize: 10,
    fontFamily: "monospace",
  },
  settledPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: theme.cardInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  settledText: {
    fontSize: 8,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 0.8,
    color: theme.textMuted,
  },
  marketTicker: {
    color: theme.textPrimary,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace",
    marginBottom: 10,
  },
  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  metricCell: {
    width: "47%",
    gap: 2,
  },
  metricLabel: {
    color: theme.textFaint,
    fontSize: 8,
    fontWeight: "600",
    fontFamily: "monospace",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  metricValue: {
    color: theme.textMuted,
    fontSize: 11,
    fontFamily: "monospace",
  },
  empty: {
    color: theme.textMuted,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 16,
  },
});

export default memo(AssetDetailLiveSection);

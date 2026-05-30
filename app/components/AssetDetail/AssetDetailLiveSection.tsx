import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { theme } from "../../utils/theme";
import { formatKalshiTickerLabel } from "../../utils/formatKalshiTickerLabel";
import {
  formatMomentum5m,
  formatPrice,
  rsiZone,
  rsiZoneColor,
} from "../LivePrices/utils";
import AssetDetailSection from "./AssetDetailSection";
import AssetStatTile from "./AssetStatTile";
import AssetDistanceBanner from "./AssetDistanceBanner";
import { assetDetailStyles } from "./assetDetailStyles";
import type { useAssetMarketLive } from "./useAssetMarketLive";

type LiveCtx = ReturnType<typeof useAssetMarketLive>;

interface AssetDetailLiveSectionProps {
  symbol: string;
  liveSpot: number | null;
  rsi: number | null;
  momentum5mPct: number | null;
  live: LiveCtx;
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

  const rsiStyle =
    rsi != null ? { color: rsiZoneColor(rsiZone(rsi)) } : undefined;

  const headerRight = settled ? (
    <View style={[assetDetailStyles.pill, liveStyles.settledPill]}>
      <Text style={assetDetailStyles.pillText}>SETTLED</Text>
    </View>
  ) : minutesToCloseLabel ? (
    <View style={[assetDetailStyles.pill, liveStyles.timerPill]}>
      <Text style={[assetDetailStyles.pillText, liveStyles.timerText]}>
        {minutesToCloseLabel}
      </Text>
    </View>
  ) : null;

  if (!live.hasLiveContext && strike === null) {
    return (
      <AssetDetailSection title="Live market" icon="pulse" variant="accent">
        <Text style={assetDetailStyles.emptyText}>
          No active Kalshi market in scan for this asset. Start the bot scan or
          wait for the next interval.
        </Text>
      </AssetDetailSection>
    );
  }

  const marketLabel = primaryMarket
    ? formatKalshiTickerLabel(primaryMarket.ticker)
    : activeSignal
      ? formatKalshiTickerLabel(activeSignal.ticker)
      : null;

  return (
    <AssetDetailSection
      title="Live market"
      icon="pulse"
      variant="accent"
      right={headerRight}
      subtitle="Kalshi interval · spot vs strike in real time"
    >
      {marketLabel ? (
        <View style={assetDetailStyles.marketChip}>
          <Text style={assetDetailStyles.marketChipText}>{marketLabel}</Text>
        </View>
      ) : null}

      <AssetDistanceBanner
        distPct={distPct}
        strike={strike}
        spotLabel={
          liveSpot != null ? `$${formatPrice(liveSpot, symbol)}` : null
        }
      />

      <View style={assetDetailStyles.statGrid}>
        <AssetStatTile
          label="Spot"
          value={liveSpot != null ? `$${formatPrice(liveSpot, symbol)}` : "—"}
        />
        <AssetStatTile
          label="Strike"
          value={strike != null ? `$${formatPrice(strike, symbol)}` : "—"}
        />
        <AssetStatTile
          label="RSI"
          value={rsi != null ? rsiZone(rsi) : "—"}
          valueStyle={rsiStyle}
        />
        <AssetStatTile
          label="5m momentum"
          value={
            momentum5mPct != null ? formatMomentum5m(momentum5mPct) : "—"
          }
        />
        {primaryMarket ? (
          <>
            <AssetStatTile
              label="Edge"
              value={`${primaryMarket.edgePct.toFixed(1)}%`}
              valueStyle={{ color: theme.accentBright }}
            />
            <AssetStatTile
              label="YES ask"
              value={`${(primaryMarket.impliedYesAsk * 100).toFixed(0)}¢`}
            />
            <AssetStatTile
              label="NO ask"
              value={`${(primaryMarket.impliedNoAsk * 100).toFixed(0)}¢`}
            />
          </>
        ) : null}
        {activeSignal ? (
          <AssetStatTile
            label="Signal"
            value={`${activeSignal.side?.toUpperCase() ?? "—"} · ${activeSignal.edgePct.toFixed(1)}% edge`}
            valueStyle={{ color: theme.accent }}
            wide
          />
        ) : (
          <AssetStatTile
            label="Scanned"
            value={`${prefixMarketCount} market${prefixMarketCount === 1 ? "" : "s"}`}
            wide
          />
        )}
      </View>
    </AssetDetailSection>
  );
};

const liveStyles = StyleSheet.create({
  settledPill: {
    borderColor: theme.borderStrong,
  },
  timerPill: {
    borderColor: theme.accentBorderStrong,
    backgroundColor: theme.accentMutedBgAlt,
  },
  timerText: {
    color: theme.accent,
  },
});

export default memo(AssetDetailLiveSection);

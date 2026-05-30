import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import type { TickerData } from "../../store/cryptoPricesSlice";
import { theme } from "../../utils/theme";
import RollingNumber from "../RollingNumber/RollingNumber";
import PriceSparkline from "../LivePrices/PriceSparkline";
import {
  formatMomentum5m,
  formatPrice,
  rsiZone,
  rsiZoneColor,
} from "../LivePrices/utils";
import {
  PRICE_CARD_AI_ENTRY_COPY,
  type PriceCardAiEntryLabel,
} from "../LivePrices/aiEntryLabel";
import AssetDetailSection from "./AssetDetailSection";
import AssetStatTile from "./AssetStatTile";
import AssetDistanceBanner from "./AssetDistanceBanner";
import { assetDetailStyles } from "./assetDetailStyles";

interface AssetDetailHeroProps {
  symbol: string;
  label: string;
  ticker: TickerData | undefined;
  sparklinePrices: number[];
  rsi: number | null;
  momentum5mPct: number | null;
  distanceStrike: number | null;
  isActive: boolean;
  aiEntryLabel: PriceCardAiEntryLabel | null;
  connected: boolean;
}

const AssetDetailHero: FC<AssetDetailHeroProps> = ({
  symbol,
  label,
  ticker,
  sparklinePrices,
  rsi,
  momentum5mPct,
  distanceStrike,
  isActive,
  aiEntryLabel,
  connected,
}) => {
  const aiCopy =
    aiEntryLabel != null ? PRICE_CARD_AI_ENTRY_COPY[aiEntryLabel] : null;
  const hasDistanceStrike = ticker != null && distanceStrike !== null;
  const distPct = hasDistanceStrike
    ? ((ticker.price - distanceStrike) / distanceStrike) * 100
    : null;
  const up =
    distPct !== null ? distPct >= 0 : ticker ? ticker.changePct >= 0 : true;
  const changeColor = up ? theme.success : theme.error;
  const rsiColorStyle =
    rsi != null ? { color: rsiZoneColor(rsiZone(rsi)) } : undefined;

  const livePill = (
    <View style={[assetDetailStyles.pill, connected && styles.livePillOn]}>
      <View
        style={[
          styles.dot,
          { backgroundColor: connected ? theme.success : theme.error },
        ]}
      />
      <Text style={[assetDetailStyles.pillText, connected && styles.liveTextOn]}>
        {connected ? "LIVE" : "CONNECTING"}
      </Text>
    </View>
  );

  return (
    <AssetDetailSection
      variant="hero"
      title={label}
      icon="stats-chart"
      right={livePill}
    >
      <View style={styles.titleRow}>
        <Text style={styles.symbol}>{symbol}</Text>
        <View style={styles.badgeRow}>
          {isActive ? (
            <View style={styles.activeBadge}>
              <Text style={styles.activeBadgeText}>ACTIVE</Text>
            </View>
          ) : null}
          {aiCopy ? (
            <View
              style={[
                styles.aiBadge,
                aiEntryLabel === "predicted_win" && styles.aiBadgeWin,
                aiEntryLabel === "predicted_loss" && styles.aiBadgeLoss,
                aiEntryLabel === "not_applied" && styles.aiBadgeMuted,
              ]}
            >
              <Text
                style={[
                  styles.aiBadgeText,
                  aiEntryLabel === "predicted_win" && styles.aiBadgeTextWin,
                  aiEntryLabel === "predicted_loss" && styles.aiBadgeTextLoss,
                  aiEntryLabel === "not_applied" && styles.aiBadgeTextMuted,
                ]}
              >
                {aiCopy.short}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {ticker ? (
        <>
          <View style={styles.priceBlock}>
            <View style={styles.priceMain}>
              <Text style={styles.priceDollar}>$</Text>
              <RollingNumber
                value={formatPrice(ticker.price, symbol)}
                rowHeight={36}
                durationMs={250}
                textStyle={styles.price}
              />
            </View>
            {sparklinePrices.length >= 2 ? (
              <View style={styles.sparkWrap}>
                <PriceSparkline prices={sparklinePrices} />
              </View>
            ) : null}
          </View>

          <Text style={[styles.changeLine, { color: changeColor }]}>
            {distPct !== null
              ? `${distPct >= 0 ? "+" : ""}${distPct.toFixed(2)}% from strike`
              : `${ticker.changePct >= 0 ? "+" : ""}${ticker.changePct.toFixed(2)}% · 24h`}
          </Text>

          <AssetDistanceBanner
            distPct={distPct}
            strike={distanceStrike}
            spotLabel={
              ticker ? `$${formatPrice(ticker.price, symbol)}` : null
            }
          />

          <View style={assetDetailStyles.statGrid}>
            <AssetStatTile
              label="24h low"
              value={`$${formatPrice(ticker.low24h, symbol)}`}
            />
            <AssetStatTile
              label="24h high"
              value={`$${formatPrice(ticker.high24h, symbol)}`}
            />
            <AssetStatTile
              label="RSI"
              value={rsi != null ? rsiZone(rsi) : "—"}
              valueStyle={rsiColorStyle}
            />
            <AssetStatTile
              label="5m momentum"
              value={
                momentum5mPct != null
                  ? formatMomentum5m(momentum5mPct)
                  : "—"
              }
            />
            {distanceStrike !== null ? (
              <AssetStatTile
                label="Strike"
                value={`$${formatPrice(distanceStrike, symbol)}`}
                wide
              />
            ) : null}
          </View>
        </>
      ) : (
        <Text style={assetDetailStyles.emptyText}>Waiting for ticker…</Text>
      )}
    </AssetDetailSection>
  );
};

const styles = StyleSheet.create({
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 4,
  },
  symbol: {
    color: theme.textPrimary,
    fontSize: 28,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 2,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  activeBadge: {
    backgroundColor: theme.accentMutedBg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.accentBorderStrong,
  },
  activeBadgeText: {
    color: theme.accent,
    fontSize: 9,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 0.8,
  },
  aiBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  aiBadgeWin: {
    backgroundColor: theme.successMutedBg,
    borderColor: theme.successBorderMuted,
  },
  aiBadgeLoss: {
    backgroundColor: theme.errorMutedBg,
    borderColor: theme.errorBorderSoft,
  },
  aiBadgeMuted: {
    backgroundColor: theme.cardInset,
    borderColor: theme.border,
  },
  aiBadgeText: {
    fontSize: 9,
    fontWeight: "800",
    fontFamily: "monospace",
  },
  aiBadgeTextWin: { color: theme.success },
  aiBadgeTextLoss: { color: theme.error },
  aiBadgeTextMuted: { color: theme.textMuted },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  livePillOn: {
    borderColor: theme.successBorderMuted,
    backgroundColor: theme.successMutedBg,
  },
  liveTextOn: {
    color: theme.successMuted,
  },
  priceBlock: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 12,
    marginBottom: 4,
  },
  priceMain: {
    flexDirection: "row",
    alignItems: "flex-end",
    flex: 1,
    minWidth: 0,
  },
  priceDollar: {
    color: theme.textPrimary,
    fontSize: 30,
    fontWeight: "300",
    fontFamily: "monospace",
    lineHeight: 36,
    opacity: 0.7,
  },
  price: {
    color: theme.textPrimary,
    fontSize: 34,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: -0.5,
  },
  sparkWrap: {
    transform: [{ scale: 1.5 }],
    marginBottom: 4,
  },
  changeLine: {
    fontSize: 13,
    fontWeight: "600",
    fontFamily: "monospace",
    marginBottom: 4,
  },
});

export default memo(AssetDetailHero);

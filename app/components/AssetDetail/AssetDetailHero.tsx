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
import { priceTileChrome } from "../LivePrices/styles";
import {
  dashboardPanelContainer,
} from "../../constants/dashboardChrome";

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

  return (
    <View
      style={[
        styles.panel,
        priceTileChrome.surface,
        isActive && priceTileChrome.surfaceActive,
      ]}
    >
      <View style={styles.topRow}>
        <View style={styles.titleBlock}>
          <Text style={styles.label}>{label}</Text>
          <View style={styles.symbolRow}>
            <Text style={styles.symbol}>{symbol}</Text>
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
        <View style={styles.livePill}>
          <View
            style={[
              styles.dot,
              {
                backgroundColor: connected ? theme.success : theme.error,
              },
            ]}
          />
          <Text style={styles.liveText}>
            {connected ? "LIVE" : "CONNECTING"}
          </Text>
        </View>
      </View>

      {ticker ? (
        <>
          <View style={styles.priceRow}>
            <Text style={styles.priceDollar}>$</Text>
            <RollingNumber
              value={formatPrice(ticker.price, symbol)}
              rowHeight={28}
              durationMs={250}
              textStyle={styles.price}
            />
            {sparklinePrices.length >= 2 ? (
              <View style={styles.sparkWrap}>
                <PriceSparkline prices={sparklinePrices} />
              </View>
            ) : null}
          </View>
          <Text style={[styles.change, { color: changeColor }]}>
            {distPct !== null
              ? `${distPct >= 0 ? "+" : ""}${distPct.toFixed(2)}% from strike`
              : `${ticker.changePct >= 0 ? "+" : ""}${ticker.changePct.toFixed(2)}% 24h`}
          </Text>

          <View style={styles.metricsGrid}>
            <Metric label="24h low" value={`$${formatPrice(ticker.low24h, symbol)}`} />
            <Metric label="24h high" value={`$${formatPrice(ticker.high24h, symbol)}`} />
            <Metric
              label="RSI"
              value={rsi != null ? rsiZone(rsi) : "—"}
              valueStyle={rsiColorStyle}
            />
            <Metric
              label="5m mom"
              value={
                momentum5mPct != null ? formatMomentum5m(momentum5mPct) : "—"
              }
            />
            {distanceStrike !== null ? (
              <Metric
                label="Strike"
                value={`$${formatPrice(distanceStrike, symbol)}`}
                wide
              />
            ) : null}
          </View>
        </>
      ) : (
        <Text style={styles.waiting}>Waiting for ticker…</Text>
      )}
    </View>
  );
};

function Metric({
  label,
  value,
  valueStyle,
  wide,
}: {
  label: string;
  value: string;
  valueStyle?: { color: string };
  wide?: boolean;
}) {
  return (
    <View style={[styles.metricCell, wide && styles.metricCellWide]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, valueStyle]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    ...dashboardPanelContainer,
    padding: 14,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 10,
    gap: 8,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  label: {
    color: theme.textSubtle,
    fontSize: 11,
    fontFamily: "monospace",
  },
  symbolRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  symbol: {
    color: theme.textPrimary,
    fontSize: 22,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1,
  },
  activeBadge: {
    backgroundColor: theme.accentMutedBg,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.accentBorderStrong,
  },
  activeBadgeText: {
    color: theme.accent,
    fontSize: 8,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 0.75,
  },
  aiBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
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
    fontSize: 8,
    fontWeight: "800",
    fontFamily: "monospace",
  },
  aiBadgeTextWin: { color: theme.success },
  aiBadgeTextLoss: { color: theme.error },
  aiBadgeTextMuted: { color: theme.textMuted },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.cardInset,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  liveText: {
    fontSize: 8,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1,
    color: theme.textMuted,
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 6,
  },
  priceDollar: {
    color: theme.textPrimary,
    fontSize: 26,
    fontWeight: "700",
    fontFamily: "monospace",
    lineHeight: 28,
  },
  price: {
    color: theme.textPrimary,
    fontSize: 26,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  sparkWrap: {
    marginLeft: "auto",
    transform: [{ scale: 1.35 }],
  },
  change: {
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace",
    marginBottom: 12,
  },
  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.borderDivider,
  },
  metricCell: {
    width: "47%",
    gap: 2,
  },
  metricCellWide: {
    width: "100%",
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
  waiting: {
    color: theme.textFaint,
    fontSize: 12,
    fontFamily: "monospace",
  },
});

export default memo(AssetDetailHero);

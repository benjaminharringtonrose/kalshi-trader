import React, { FC, memo } from "react";
import {
  View,
  Text,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import ScalePressable from "../ScalePressable/ScalePressable";
import type { TickerData } from "../../store/cryptoPricesSlice";
import { theme } from "../../utils/theme";
import RollingNumber from "../RollingNumber/RollingNumber";
import PriceSparkline from "./PriceSparkline";
import { priceTileChrome } from "./styles";
import {
  PRICE_CARD_AI_ENTRY_COPY,
  type PriceCardAiEntryLabel,
} from "./aiEntryLabel";
import { formatMomentum5m, rsiZone, rsiZoneColor, formatPrice } from "./utils";

interface PriceCardProps {
  symbol: string;
  ticker: TickerData | undefined;
  sparklinePrices?: number[];
  rsi: number | null;
  momentum5mPct: number | null;
  distanceStrike: number | null;
  isActive: boolean;
  aiEntryLabel?: PriceCardAiEntryLabel | null;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

const PriceCard: FC<PriceCardProps> = ({
  symbol,
  ticker,
  sparklinePrices = [],
  rsi,
  momentum5mPct,
  distanceStrike,
  isActive,
  aiEntryLabel = null,
  onPress,
  style,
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

  const surfaceStyle = [
    priceTileChrome.surface,
    isActive && priceTileChrome.surfaceActive,
    style,
  ];

  const body = (
    <>
      {ticker ? (
        <>
          <View style={styles.headlineRow}>
            <View style={styles.headlineLeft}>
              <View style={styles.symbolRow}>
                <Text style={styles.symbol}>{symbol}</Text>
                <View style={styles.badgeRow}>
                  {isActive ? (
                    <View
                      style={styles.activeBadge}
                      accessibilityLabel="Open position"
                    >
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
                      accessibilityLabel={aiCopy.accessibility}
                    >
                      <Text
                        style={[
                          styles.aiBadgeText,
                          aiEntryLabel === "predicted_win" &&
                            styles.aiBadgeTextWin,
                          aiEntryLabel === "predicted_loss" &&
                            styles.aiBadgeTextLoss,
                          aiEntryLabel === "not_applied" &&
                            styles.aiBadgeTextMuted,
                        ]}
                      >
                        {aiCopy.short}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <View style={styles.priceRow}>
                <Text style={styles.priceDollar}>$</Text>
                <RollingNumber
                  value={formatPrice(ticker.price, symbol)}
                  rowHeight={17}
                  durationMs={250}
                  textStyle={styles.price}
                />
              </View>
            </View>
            {sparklinePrices.length >= 2 ? (
              <PriceSparkline prices={sparklinePrices} />
            ) : null}
          </View>
          <Text style={[styles.change, { color: changeColor }]}>
            {distPct !== null
              ? `${distPct >= 0 ? "+" : ""}${distPct.toFixed(2)}% from strike`
              : `${ticker.changePct >= 0 ? "+" : ""}${ticker.changePct.toFixed(2)}% 24h`}
          </Text>
          <View style={styles.metricsBlock}>
            {distanceStrike !== null ? (
              <>
                <View style={styles.metricRow}>
                  <Text style={styles.rangeLabel}>STRIKE</Text>
                  <Text style={styles.rangeValue}>
                    ${formatPrice(distanceStrike, symbol)}
                  </Text>
                </View>
                <View style={styles.metricRow}>
                  <Text style={[styles.rangeLabel, rsiColorStyle]}>RSI</Text>
                  <Text
                    style={[
                      rsi != null ? styles.rangeValue : styles.rangeValueMuted,
                      rsiColorStyle,
                    ]}
                  >
                    {rsi != null ? rsiZone(rsi) : "—"}
                  </Text>
                </View>
                <View style={styles.metricRow}>
                  <Text style={styles.rangeLabel}>5M mom</Text>
                  <Text
                    style={
                      momentum5mPct != null
                        ? styles.rangeValue
                        : styles.rangeValueMuted
                    }
                  >
                    {momentum5mPct != null
                      ? formatMomentum5m(momentum5mPct)
                      : "—"}
                  </Text>
                </View>
              </>
            ) : (
              <View style={styles.metricRow}>
                <Text style={styles.rangeLabel}>24h</Text>
                <Text style={styles.rangeValueMuted} numberOfLines={2}>
                  L ${formatPrice(ticker.low24h, symbol)} · H $
                  {formatPrice(ticker.high24h, symbol)}
                </Text>
              </View>
            )}
          </View>
        </>
      ) : (
        <Text style={styles.waiting}>—</Text>
      )}
    </>
  );

  if (onPress) {
    return (
      <ScalePressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${symbol} price details`}
        style={{ flex: 1 }}
        contentStyle={surfaceStyle}
      >
        {body}
      </ScalePressable>
    );
  }

  return <View style={surfaceStyle}>{body}</View>;
};

const styles = StyleSheet.create({
  headlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  headlineLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  symbolRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "nowrap",
    gap: 4,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "nowrap",
    gap: 2,
    flexShrink: 0,
  },
  symbol: {
    color: theme.textSecondary,
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    flexShrink: 0,
  },
  activeBadge: {
    backgroundColor: theme.accentMutedBg,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.accentBorderStrong,
    flexShrink: 0,
  },
  activeBadgeText: {
    color: theme.accent,
    fontSize: 8,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 0.75,
  },
  aiBadge: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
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
    letterSpacing: 0.5,
  },
  aiBadgeTextWin: {
    color: theme.success,
  },
  aiBadgeTextLoss: {
    color: theme.error,
  },
  aiBadgeTextMuted: {
    color: theme.textMuted,
  },
  metricsBlock: {
    marginTop: 5,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.borderDivider,
    gap: 3,
  },
  metricRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  price: {
    color: theme.textPrimary,
    fontSize: 15,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 0,
  },
  priceDollar: {
    color: theme.textPrimary,
    fontSize: 15,
    fontWeight: "700",
    fontFamily: "monospace",
    lineHeight: 17,
  },
  change: {
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
    letterSpacing: 0.15,
  },
  rangeLabel: {
    color: theme.textFaint,
    fontSize: 8,
    fontWeight: "600",
    fontFamily: "monospace",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    flexShrink: 0,
  },
  rangeValue: {
    color: theme.textMuted,
    fontSize: 9,
    fontFamily: "monospace",
    textAlign: "right",
    flex: 1,
    minWidth: 0,
  },
  rangeValueMuted: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
    textAlign: "right",
    flex: 1,
    flexWrap: "wrap",
    minWidth: 0,
  },
  waiting: {
    color: theme.textFaint,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: "monospace",
    marginTop: 2,
  },
});

export default memo(PriceCard);

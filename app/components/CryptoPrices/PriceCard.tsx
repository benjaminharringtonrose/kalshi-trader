import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import type { TickerData } from "../../store/cryptoPricesSlice";
import { formatPrice } from "../utils/cryptoPrices";
import { theme } from "../../lib/theme";
import RollingNumber from "../RollingNumber";
import { formatMomentum5m, rsiZone, rsiZoneColor } from "./utils";

interface PriceCardProps {
  symbol: string;
  ticker: TickerData | undefined;
  rsi: number | null;
  momentum5mPct: number | null;
  distanceStrike: number | null;
  isActive: boolean;
}

const PriceCard: FC<PriceCardProps> = ({
  symbol,
  ticker,
  rsi,
  momentum5mPct,
  distanceStrike,
  isActive,
}) => {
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
    <View style={[styles.card, isActive && styles.cardActive]}>
      <View style={styles.symbolRow}>
        <Text style={styles.symbol}>{symbol}</Text>
        {isActive ? (
          <View style={styles.activeBadge}>
            <Text style={styles.activeBadgeText}>ACTIVE</Text>
          </View>
        ) : null}
      </View>

      {ticker ? (
        <>
          <View style={styles.priceRow}>
            <Text style={styles.priceDollar}>$</Text>
            <RollingNumber
              value={formatPrice(ticker.price, symbol)}
              rowHeight={20}
              durationMs={250}
              textStyle={styles.price}
            />
          </View>
          <Text style={[styles.change, { color: changeColor }]}>
            {distPct !== null
              ? `${distPct >= 0 ? "+" : ""}${distPct.toFixed(2)}% from strike`
              : `${ticker.changePct >= 0 ? "+" : ""}${ticker.changePct.toFixed(2)}% 24h`}
          </Text>
          {distanceStrike !== null ? (
            <>
              <View style={styles.rangeRow}>
                <Text style={styles.rangeLabel}>STRIKE:</Text>
                <Text style={styles.rangeValue}>
                  {" "}
                  ${formatPrice(distanceStrike, symbol)}
                </Text>
              </View>
              <View style={styles.rangeRow}>
                <Text style={[styles.rangeLabel, rsiColorStyle]}>RSI:</Text>
                <Text
                  style={[
                    rsi != null ? styles.rangeValue : styles.rangeValueMuted,
                    rsiColorStyle,
                  ]}
                >
                  {" "}
                  {rsi != null ? rsiZone(rsi) : "—"}
                </Text>
              </View>
              <View style={styles.rangeRow}>
                <Text style={styles.rangeLabel}>MOMENTUM (5M):</Text>
                <Text
                  style={
                    momentum5mPct != null
                      ? styles.rangeValue
                      : styles.rangeValueMuted
                  }
                >
                  {" "}
                  {momentum5mPct != null
                    ? formatMomentum5m(momentum5mPct)
                    : "—"}
                </Text>
              </View>
            </>
          ) : (
            <View style={styles.rangeRow}>
              <Text style={styles.rangeLabel}>L</Text>
              <Text style={styles.rangeValue}>
                ${formatPrice(ticker.low24h, symbol)}
              </Text>
              <Text style={styles.rangeSep}>/</Text>
              <Text style={styles.rangeLabel}>H</Text>
              <Text style={styles.rangeValue}>
                ${formatPrice(ticker.high24h, symbol)}
              </Text>
            </View>
          )}
        </>
      ) : (
        <Text style={styles.waiting}>--</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.card,
    padding: 10,
    borderRadius: theme.radiusCard,
    borderWidth: 1,
    borderColor: theme.border,
  },
  cardActive: {
    backgroundColor: theme.cardActive,
    borderColor: theme.borderActive,
  },
  symbolRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    marginBottom: 4,
  },
  symbol: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
    flexShrink: 0,
  },
  activeBadge: {
    backgroundColor: theme.accentMutedBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  activeBadgeText: {
    color: theme.accent,
    fontSize: 8,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 0.6,
  },
  price: {
    color: theme.textPrimary,
    fontSize: 16,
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
    fontSize: 16,
    fontWeight: "700",
    fontFamily: "monospace",
    lineHeight: 20,
  },
  change: {
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace",
    marginTop: 2,
  },
  rangeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
    gap: 2,
  },
  rangeLabel: {
    color: theme.textFaint,
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  rangeValue: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
  },
  rangeValueMuted: {
    color: theme.textFaint,
    fontSize: 9,
    fontFamily: "monospace",
  },
  rangeSep: {
    color: theme.textDark,
    fontSize: 9,
    fontFamily: "monospace",
    marginHorizontal: 2,
  },
  waiting: {
    color: theme.textFaint,
    fontSize: 16,
    fontWeight: "700",
    fontFamily: "monospace",
  },
});

export default memo(PriceCard);

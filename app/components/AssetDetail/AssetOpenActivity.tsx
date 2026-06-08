import React, { FC, memo, useMemo } from "react";
import { View, Text, StyleSheet } from "react-native";
import {
  selectLiveTrades,
  selectPositions,
  selectRecentTrades,
} from "../../store/selectors";
import { theme } from "../../utils/theme";
import { isOpenSectionTrade } from "../TradeBlotter/utils";
import { formatPrice } from "../LivePrices/utils";
import AssetDetailSection from "./AssetDetailSection";
import { assetDetailStyles } from "./assetDetailStyles";
import { useAppSelector } from "@/store/store";

interface AssetOpenActivityProps {
  kalshiPrefix: string;
  symbol: string;
}

const AssetOpenActivity: FC<AssetOpenActivityProps> = ({
  kalshiPrefix,
  symbol,
}) => {
  const liveTrades = useAppSelector(selectLiveTrades);
  const positions = useAppSelector(selectPositions);
  const recentTrades = useAppSelector(selectRecentTrades);

  const { openTrades, position, recentSettled } = useMemo(() => {
    const open = liveTrades.filter(
      (t) => isOpenSectionTrade(t) && t.ticker.startsWith(kalshiPrefix),
    );
    const pos = positions.find(
      (p) =>
        p.ticker.startsWith(kalshiPrefix) &&
        (p.yesContracts > 0 || p.noContracts > 0),
    );
    const settled = recentTrades
      .filter(
        (t) =>
          t.ticker.startsWith(kalshiPrefix) &&
          t.status === "settled" &&
          t.settledAt,
      )
      .slice(0, 5);
    return { openTrades: open, position: pos, recentSettled: settled };
  }, [liveTrades, positions, recentTrades, kalshiPrefix]);

  const hasContent =
    openTrades.length > 0 || position != null || recentSettled.length > 0;

  if (!hasContent) return null;

  return (
    <AssetDetailSection title="Activity" icon="list">
      {position != null ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Position</Text>
          <View style={styles.rowCard}>
            <Text style={styles.rowText}>
              {position.yesContracts > 0
                ? `${position.yesContracts} YES`
                : `${position.noContracts} NO`}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {position.ticker}
            </Text>
          </View>
        </View>
      ) : null}

      {openTrades.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Open trades</Text>
          {openTrades.map((t) => (
            <View key={t.id} style={styles.rowCard}>
              <Text style={styles.rowText} numberOfLines={1}>
                {t.yesContracts > 0 ? "YES" : "NO"} · {t.title ?? t.ticker}
              </Text>
              <Text style={styles.meta}>
                {t.yesContracts > 0
                  ? `${t.yesContracts} @ $${formatPrice(t.yesPrice, symbol)}`
                  : `${t.noContracts} @ $${formatPrice(t.noPrice, symbol)}`}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {recentSettled.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Recent settled</Text>
          {recentSettled.map((t) => (
            <View key={t.id} style={styles.rowCard}>
              <Text style={styles.rowText} numberOfLines={1}>
                {t.title ?? t.ticker}
              </Text>
              <Text
                style={[
                  styles.meta,
                  {
                    color: (t.pnl ?? 0) >= 0 ? theme.success : theme.error,
                    fontWeight: "600",
                  },
                ]}
              >
                {t.pnl != null
                  ? `${t.pnl >= 0 ? "+" : ""}$${t.pnl.toFixed(2)}`
                  : "—"}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </AssetDetailSection>
  );
};

const styles = StyleSheet.create({
  block: {
    marginBottom: 14,
    gap: 8,
  },
  blockLabel: {
    ...assetDetailStyles.statLabel,
  },
  rowCard: {
    padding: 10,
    borderRadius: 8,
    backgroundColor: theme.cardInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    gap: 3,
  },
  rowText: {
    color: theme.textPrimary,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  meta: {
    color: theme.textMuted,
    fontSize: 10,
    fontFamily: "monospace",
  },
});

export default memo(AssetOpenActivity);

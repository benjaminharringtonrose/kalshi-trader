import React, { FC, memo, useMemo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { useSelector } from "react-redux";
import {
  selectLiveTrades,
  selectPositions,
  selectRecentTrades,
} from "../../store/selectors";
import { theme } from "../../utils/theme";
import { isOpenSectionTrade } from "../TradeBlotter/utils";
import {
  dashboardPanelContainer,
  dashboardPanelHeaderRow,
  dashboardSectionTitleText,
} from "../../constants/dashboardChrome";
import { formatPrice } from "../LivePrices/utils";

interface AssetOpenActivityProps {
  kalshiPrefix: string;
  symbol: string;
}

const AssetOpenActivity: FC<AssetOpenActivityProps> = ({
  kalshiPrefix,
  symbol,
}) => {
  const liveTrades = useSelector(selectLiveTrades);
  const positions = useSelector(selectPositions);
  const recentTrades = useSelector(selectRecentTrades);

  const { openTrades, position, recentSettled } = useMemo(() => {
    const open = liveTrades.filter(
      (t) =>
        isOpenSectionTrade(t) && t.ticker.startsWith(kalshiPrefix),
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
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>Activity</Text>
      </View>

      {position != null ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Position</Text>
          <Text style={styles.rowText}>
            {position.yesContracts > 0
              ? `${position.yesContracts} YES`
              : `${position.noContracts} NO`}{" "}
            · {position.ticker}
          </Text>
        </View>
      ) : null}

      {openTrades.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Open trades</Text>
          {openTrades.map((t) => (
            <View key={t.id} style={styles.tradeRow}>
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
            <View key={t.id} style={styles.tradeRow}>
              <Text style={styles.rowText} numberOfLines={1}>
                {t.title ?? t.ticker}
              </Text>
              <Text
                style={[
                  styles.meta,
                  {
                    color:
                      (t.pnl ?? 0) >= 0 ? theme.success : theme.error,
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
  block: {
    marginBottom: 12,
    gap: 6,
  },
  blockLabel: {
    color: theme.textFaint,
    fontSize: 8,
    fontWeight: "600",
    fontFamily: "monospace",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  tradeRow: {
    gap: 2,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.borderDivider,
  },
  rowText: {
    color: theme.textPrimary,
    fontSize: 11,
    fontFamily: "monospace",
  },
  meta: {
    color: theme.textMuted,
    fontSize: 10,
    fontFamily: "monospace",
  },
});

export default memo(AssetOpenActivity);

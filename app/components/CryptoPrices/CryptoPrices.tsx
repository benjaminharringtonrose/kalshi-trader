import React, { FC, memo, useMemo } from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../../store/store";
import { LIVE_PRICE_PRODUCTS } from "../../lib/liveCryptoAssets";
import { DEFAULT_CRYPTO_EVENT_PREFIXES } from "../../lib/scanMarkets";
import { parseStrike } from "../utils/cryptoPrices";
import { isOpenSectionTrade } from "../TradeBlotter/utils";
import { theme } from "../../lib/theme";
import PriceCard from "./PriceCard";
import {
  CRYPTO_PRICES_COLUMN_COUNT_DEFAULT,
  CRYPTO_PRICES_COLUMN_COUNT_WIDE,
  CRYPTO_PRICES_GRID_WIDE_MIN_PX,
} from "./constants";
import { chunkIntoRows, referenceStrikeForDistance } from "./utils";

const CryptoPrices: FC = () => {
  const { tickers, rsiByProductId, momentum5mByProductId, connected } =
    useSelector((s: RootState) => s.cryptoPrices);
  const cfg = useSelector((s: RootState) => s.bot.config);
  const trades = useSelector((s: RootState) => s.trades.recentTrades);
  const positions = useSelector((s: RootState) => s.positions.positions);
  const scannedMarkets = useSelector(
    (s: RootState) => s.signals.scannedMarkets,
  );
  const signals = useSelector((s: RootState) => s.signals.signals);
  const { width } = useWindowDimensions();
  const columns =
    width >= CRYPTO_PRICES_GRID_WIDE_MIN_PX
      ? CRYPTO_PRICES_COLUMN_COUNT_WIDE
      : CRYPTO_PRICES_COLUMN_COUNT_DEFAULT;

  const enabledScanPrefixes = useMemo(
    () =>
      new Set(
        cfg?.cryptoEventPrefixes?.length
          ? cfg.cryptoEventPrefixes
          : DEFAULT_CRYPTO_EVENT_PREFIXES,
      ),
    [cfg?.cryptoEventPrefixes],
  );

  const visibleProducts = useMemo(
    () =>
      LIVE_PRICE_PRODUCTS.filter((p) =>
        enabledScanPrefixes.has(`KX${p.symbol}`),
      ),
    [enabledScanPrefixes],
  );

  const { distanceStrikeBySymbol, activeBySymbol } = useMemo(() => {
    const distanceStrikes: Record<string, number> = {};
    const active: Record<string, boolean> = {};
    /** Match blotter OPEN: filled live legs only — not `pending` (orders not yet live). */
    const openTrades = trades
      .filter(isOpenSectionTrade)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    for (const p of visibleProducts) {
      const prefix = `KX${p.symbol}`;
      const hasOpenTrade = openTrades.some((t) => t.ticker.startsWith(prefix));
      const hasPosition = positions.some(
        (pos) =>
          pos.ticker.startsWith(prefix) &&
          (pos.yesContracts > 0 || pos.noContracts > 0),
      );
      active[p.symbol] = hasOpenTrade || hasPosition;
      const trade = openTrades.find((t) => t.ticker.startsWith(prefix));
      let tradeStrike: number | null = null;
      if (trade) {
        const s = parseStrike(trade.title);
        if (s !== null) {
          tradeStrike = s;
        }
      }
      const ref =
        tradeStrike === null
          ? referenceStrikeForDistance(prefix, scannedMarkets, signals, trades)
          : null;
      const dist = tradeStrike ?? ref;
      if (dist !== null) distanceStrikes[p.symbol] = dist;
    }
    return {
      distanceStrikeBySymbol: distanceStrikes,
      activeBySymbol: active,
    };
  }, [trades, positions, scannedMarkets, signals, visibleProducts]);

  const rows = useMemo(
    () => chunkIntoRows(visibleProducts, columns),
    [visibleProducts, columns],
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>LIVE PRICES</Text>
        <View style={styles.statusRow}>
          <View
            style={[
              styles.dot,
              { backgroundColor: connected ? theme.success : theme.error },
            ]}
          />
          <Text style={styles.statusText}>
            {connected ? "LIVE" : "CONNECTING"}
          </Text>
        </View>
      </View>

      {rows.map((row, ri) => (
        <View key={ri} style={styles.row}>
          {row.map((p) => (
            <View key={p.id} style={styles.cell}>
              <PriceCard
                symbol={p.symbol}
                ticker={tickers[p.id]}
                rsi={rsiByProductId[p.id] ?? tickers[p.id]?.rsi ?? null}
                momentum5mPct={
                  momentum5mByProductId[p.id] ??
                  tickers[p.id]?.momentum5mPct ??
                  null
                }
                distanceStrike={distanceStrikeBySymbol[p.symbol] ?? null}
                isActive={activeBySymbol[p.symbol] ?? false}
              />
            </View>
          ))}
          {row.length < columns &&
            Array.from({ length: columns - row.length }).map((_, j) => (
              <View key={`pad-${j}`} style={styles.cell} />
            ))}
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.panel,
    padding: 12,
    borderRadius: theme.radiusPanel,
    borderWidth: 1,
    borderColor: theme.border,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  title: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusText: {
    color: theme.textSubtle,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  row: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 8,
  },
  cell: {
    flex: 1,
  },
});

export default memo(CryptoPrices);

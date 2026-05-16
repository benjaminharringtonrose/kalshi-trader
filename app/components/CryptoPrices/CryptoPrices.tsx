import React, { FC, memo, useMemo } from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectCryptoPricesState,
} from "../../store/selectors";
import { LIVE_PRICE_PRODUCTS } from "../../utils/liveCryptoAssets";
import { DEFAULT_CRYPTO_EVENT_PREFIXES } from "../../utils/scanMarkets";
import { theme } from "../../utils/theme";
import PriceCard from "./PriceCard";
import CryptoPricesSkeleton from "./CryptoPricesSkeleton";
import { useCryptoPriceStrikeAndActive } from "./hooks/useCryptoPriceStrikeAndActive";
import {
  CRYPTO_PRICES_COLUMN_COUNT_DEFAULT,
  CRYPTO_PRICES_COLUMN_COUNT_WIDE,
  CRYPTO_PRICES_GRID_WIDE_MIN_PX,
} from "./constants";
import { chunkIntoRows } from "./utils";

const CryptoPrices: FC = () => {
  const { tickers, rsiByProductId, momentum5mByProductId, connected } =
    useSelector(selectCryptoPricesState);

  const cfg = useSelector(selectBotConfig);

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

  const { distanceStrikeBySymbol, activeBySymbol } =
    useCryptoPriceStrikeAndActive(visibleProducts);

  const rows = useMemo(
    () => chunkIntoRows(visibleProducts, columns),
    [visibleProducts, columns],
  );

  /** No ticker rows yet — mirror other dashboard panels instead of `--` placeholders. */
  const awaitingTickerData =
    visibleProducts.length > 0 &&
    !visibleProducts.some((p) => tickers[p.id] != null);

  return (
    <View
      style={styles.container}
      accessibilityRole={awaitingTickerData ? "progressbar" : undefined}
    >
      {awaitingTickerData ? (
        <CryptoPricesSkeleton
          columns={columns}
          tileCount={visibleProducts.length}
        />
      ) : (
        <>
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
        </>
      )}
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

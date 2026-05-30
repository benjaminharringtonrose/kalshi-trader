import React, { FC, memo, useCallback, useMemo } from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useSelector } from "react-redux";
import type { DashboardStackParamList } from "../../navigation/TabStacks";
import { getLiveCryptoAssetBySymbol } from "../../utils/liveCryptoAssets";
import {
  selectBotConfig,
  selectCryptoPricesState,
} from "../../store/selectors";
import { LIVE_PRICE_PRODUCTS } from "../../utils/liveCryptoAssets";
import { DEFAULT_CRYPTO_EVENT_PREFIXES } from "../../utils/scanMarkets";
import { theme } from "../../utils/theme";
import PriceCard from "./PriceCard";
import CryptoPricesSkeleton from "./LivePricesSkeleton";
import { useCryptoPriceStrikeAndActive } from "./hooks/useCryptoPriceStrikeAndActive";
import {
  CRYPTO_PRICES_COLUMN_COUNT_DEFAULT,
  CRYPTO_PRICES_COLUMN_COUNT_WIDE,
  CRYPTO_PRICES_GRID_WIDE_MIN_PX,
} from "./constants";
import {
  dashboardPanelContainer,
  dashboardPanelHeaderRow,
  dashboardSectionTitleText,
} from "../../constants/dashboardChrome";
import { chunkIntoRows } from "./utils";

const LivePrices: FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<DashboardStackParamList>>();

  const openAssetDetail = useCallback(
    (productId: string, symbol: string) => {
      const asset = getLiveCryptoAssetBySymbol(symbol);
      if (!asset) return;
      navigation.navigate("AssetDetail", {
        coinbaseProductId: productId,
        symbol,
        kalshiPrefix: asset.kalshiPrefix,
        label: asset.label,
      });
    },
    [navigation],
  );

  const {
    tickers,
    rsiByProductId,
    momentum5mByProductId,
    sparklineByProductId,
    connected,
  } = useSelector(selectCryptoPricesState);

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

  const { distanceStrikeBySymbol, activeBySymbol, aiEntryLabelBySymbol } =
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
            <Text style={styles.title}>Live prices</Text>
            <View style={styles.statusPill}>
              <View style={styles.statusPillInner}>
                <View
                  style={[
                    styles.dot,
                    {
                      backgroundColor: connected ? theme.success : theme.error,
                      opacity: connected ? 1 : 0.85,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.statusText,
                    connected ? styles.statusTextLive : styles.statusTextStale,
                  ]}
                >
                  {connected ? "LIVE" : "CONNECTING"}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.grid}>
            {rows.map((row, ri) => (
              <View key={ri} style={styles.row}>
                {row.map((p) => (
                  <View key={p.id} style={styles.cell}>
                    <PriceCard
                      symbol={p.symbol}
                      ticker={tickers[p.id]}
                      sparklinePrices={sparklineByProductId[p.id]}
                      rsi={rsiByProductId[p.id] ?? tickers[p.id]?.rsi ?? null}
                      momentum5mPct={
                        momentum5mByProductId[p.id] ??
                        tickers[p.id]?.momentum5mPct ??
                        null
                      }
                      distanceStrike={distanceStrikeBySymbol[p.symbol] ?? null}
                      isActive={activeBySymbol[p.symbol] ?? false}
                      aiEntryLabel={aiEntryLabelBySymbol[p.symbol] ?? null}
                      onPress={() => openAssetDetail(p.id, p.symbol)}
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
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...dashboardPanelContainer,
    padding: 10,
  },
  header: {
    ...dashboardPanelHeaderRow,
    marginBottom: 8,
    paddingBottom: 6,
  },
  title: {
    ...dashboardSectionTitleText,
  },
  grid: {
    gap: 7,
    width: "100%",
  },
  statusPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    backgroundColor: theme.cardInset,
    overflow: "hidden",
  },
  statusPillInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  statusText: {
    fontSize: 8,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  statusTextLive: {
    color: theme.successMuted,
  },
  statusTextStale: {
    color: theme.textMuted,
  },
  row: {
    flexDirection: "row",
    gap: 7,
  },
  cell: {
    flex: 1,
  },
});

export default memo(LivePrices);

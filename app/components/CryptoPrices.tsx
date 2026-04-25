import React, { useMemo } from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import type { TickerData } from "../store/cryptoPricesSlice";
import { LIVE_PRICE_PRODUCTS } from "../lib/liveCryptoAssets";
import { DEFAULT_CRYPTO_EVENT_PREFIXES } from "../lib/scanMarkets";
import { formatPrice, parseStrike } from "./utils/cryptoPrices";
import { isOpenSectionTrade } from "./utils/tradeBlotter";
import type { ScannedMarket, Signal, TradeRecord } from "../lib/types";
import RollingNumber from "./RollingNumber";

const PRODUCTS = LIVE_PRICE_PRODUCTS;

/** Best-effort strike from scan/signals when there is no open/partial trade (for inactive cards). */
function referenceStrikeFromScan(
  kalshiPrefix: string,
  scanned: ScannedMarket[],
  signals: Signal[],
): number | null {
  const sigs = signals.filter((s) => s.ticker.startsWith(kalshiPrefix));
  for (const s of sigs) {
    const k = parseStrike(s.title);
    if (k !== null) return k;
  }
  const markets = scanned.filter((m) => m.ticker.startsWith(kalshiPrefix));
  const pool = markets.some((m) => m.hasSignal)
    ? markets.filter((m) => m.hasSignal)
    : markets;
  const sorted = [...pool].sort((a, b) => b.volume - a.volume);
  for (const m of sorted) {
    const k = parseStrike(m.title);
    if (k !== null) return k;
  }
  return null;
}

/**
 * When scan/signals are empty (e.g. restricted entry hours clear `scannedMarkets`),
 * still show % from strike using the most recent trade for this series.
 */
function referenceStrikeFromRecentTrades(
  kalshiPrefix: string,
  trades: TradeRecord[],
): number | null {
  const matching = trades.filter((t) => t.ticker.startsWith(kalshiPrefix));
  const sorted = [...matching].sort(
    (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  for (const t of sorted) {
    const k = parseStrike(t.title);
    if (k !== null) return k;
  }
  return null;
}

function referenceStrikeForDistance(
  prefix: string,
  scanned: ScannedMarket[],
  signals: Signal[],
  trades: TradeRecord[],
): number | null {
  const fromScan = referenceStrikeFromScan(prefix, scanned, signals);
  if (fromScan !== null) return fromScan;
  return referenceStrikeFromRecentTrades(prefix, trades);
}

function PriceCard({
  symbol,
  ticker,
  tradeStrike,
  distanceStrike,
  showDistanceFromStrike,
  isActive,
}: {
  symbol: string;
  ticker: TickerData | undefined;
  /** From open trade — shows STRIKE row when set. */
  tradeStrike: number | null;
  /** Trade strike, else reference from scan/signals — used for % from strike. */
  distanceStrike: number | null;
  /** Show strike-distance label only when this symbol is currently scanned. */
  showDistanceFromStrike: boolean;
  isActive: boolean;
}) {
  const hasDistanceStrike =
    ticker && showDistanceFromStrike && distanceStrike !== null;
  const distPct = hasDistanceStrike
    ? ((ticker.price - distanceStrike) / distanceStrike) * 100
    : null;
  const up =
    distPct !== null
      ? distPct >= 0
      : ticker
        ? ticker.changePct >= 0
        : true;
  const changeColor = up ? "#10b981" : "#ef4444";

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
              direction="auto"
              rowHeight={20}
              durationMs={260}
              fadeSize={8}
              fadeColor="#1f2937"
              textStyle={styles.price}
            />
          </View>
          <Text style={[styles.change, { color: changeColor }]}>
            {distPct !== null
              ? `${distPct >= 0 ? "+" : ""}${distPct.toFixed(2)}% from strike`
              : `${ticker.changePct >= 0 ? "+" : ""}${ticker.changePct.toFixed(2)}% 24h`}
          </Text>
          {distanceStrike !== null ? (
            <View style={styles.rangeRow}>
              <Text style={styles.rangeLabel}>STRIKE</Text>
              <Text style={styles.rangeValue}>
                {" "}
                ${formatPrice(distanceStrike, symbol)}
              </Text>
            </View>
          ) : (
            <View style={styles.rangeRow}>
              <Text style={styles.rangeLabel}>L</Text>
              <Text style={styles.rangeValue}>${formatPrice(ticker.low24h, symbol)}</Text>
              <Text style={styles.rangeSep}>/</Text>
              <Text style={styles.rangeLabel}>H</Text>
              <Text style={styles.rangeValue}>${formatPrice(ticker.high24h, symbol)}</Text>
            </View>
          )}
        </>
      ) : (
        <Text style={styles.waiting}>--</Text>
      )}
    </View>
  );
}

export default function CryptoPrices() {
  const { tickers, connected } = useSelector(
    (s: RootState) => s.cryptoPrices,
  );
  const cfg = useSelector((s: RootState) => s.bot.config);
  const trades = useSelector((s: RootState) => s.trades.recentTrades);
  const positions = useSelector((s: RootState) => s.positions.positions);
  const scannedMarkets = useSelector((s: RootState) => s.signals.scannedMarkets);
  const signals = useSelector((s: RootState) => s.signals.signals);
  const { width } = useWindowDimensions();
  const columns = width >= 900 ? 3 : 2;
  const enabledScanPrefixes = new Set(
    cfg?.cryptoEventPrefixes?.length
      ? cfg.cryptoEventPrefixes
      : DEFAULT_CRYPTO_EVENT_PREFIXES,
  );
  const visibleProducts = useMemo(
    () =>
      PRODUCTS.filter((p) => enabledScanPrefixes.has(`KX${p.symbol}`)),
    [enabledScanPrefixes],
  );

  const {
    tradeStrikeBySymbol,
    distanceStrikeBySymbol,
    activeBySymbol,
    scannedBySymbol,
  } =
    useMemo(() => {
      const tradeStrikes: Record<string, number> = {};
      const distanceStrikes: Record<string, number> = {};
      const active: Record<string, boolean> = {};
      const scanned: Record<string, boolean> = {};
      /** Match blotter OPEN: filled live legs only — not `pending` (orders not yet live). */
      const openTrades = trades
        .filter(isOpenSectionTrade)
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
      for (const p of visibleProducts) {
        const prefix = `KX${p.symbol}`;
        scanned[p.symbol] = scannedMarkets.some((m) =>
          m.ticker.startsWith(prefix),
        );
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
            tradeStrikes[p.symbol] = s;
          }
        }
        const ref =
          tradeStrike === null
            ? referenceStrikeForDistance(
                prefix,
                scannedMarkets,
                signals,
                trades,
              )
            : null;
        const dist = tradeStrike ?? ref;
        if (dist !== null) distanceStrikes[p.symbol] = dist;
      }
      return {
        tradeStrikeBySymbol: tradeStrikes,
        distanceStrikeBySymbol: distanceStrikes,
        activeBySymbol: active,
        scannedBySymbol: scanned,
      };
    }, [trades, positions, scannedMarkets, signals, visibleProducts]);

  const rows: (typeof PRODUCTS)[] = [];
  for (let i = 0; i < visibleProducts.length; i += columns) {
    rows.push(visibleProducts.slice(i, i + columns));
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>LIVE PRICES</Text>
        <View style={styles.statusRow}>
          <View
            style={[
              styles.dot,
              { backgroundColor: connected ? "#10b981" : "#ef4444" },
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
                tradeStrike={tradeStrikeBySymbol[p.symbol] ?? null}
                distanceStrike={
                  distanceStrikeBySymbol[p.symbol] ?? null
                }
                showDistanceFromStrike={scannedBySymbol[p.symbol] ?? false}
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
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#111827",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#1f2937",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  title: {
    color: "#9ca3af",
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
    color: "#6b7280",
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
  card: {
    backgroundColor: "#1f2937",
    padding: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "transparent",
  },
  cardActive: {
    borderColor: "#60a5fa",
  },
  symbolRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    marginBottom: 4,
  },
  symbol: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
    flexShrink: 0,
  },
  activeBadge: {
    backgroundColor: "#1e3a5f",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  activeBadgeText: {
    color: "#60a5fa",
    fontSize: 8,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 0.6,
  },
  price: {
    color: "#e5e7eb",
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
    color: "#e5e7eb",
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
    color: "#4b5563",
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  rangeValue: {
    color: "#6b7280",
    fontSize: 9,
    fontFamily: "monospace",
  },
  rangeSep: {
    color: "#374151",
    fontSize: 9,
    fontFamily: "monospace",
    marginHorizontal: 2,
  },
  waiting: {
    color: "#4b5563",
    fontSize: 16,
    fontWeight: "700",
    fontFamily: "monospace",
  },
});

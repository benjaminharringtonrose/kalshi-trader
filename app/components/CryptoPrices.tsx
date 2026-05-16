import React, { useMemo } from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import type { TickerData } from "../store/cryptoPricesSlice";
import { LIVE_PRICE_PRODUCTS } from "../lib/liveCryptoAssets";
import { DEFAULT_CRYPTO_EVENT_PREFIXES } from "../lib/scanMarkets";
import { formatPrice, parseStrike } from "./utils/cryptoPrices";
import { isOpenSectionTrade } from "./TradeBlotter/utils";
import type { ScannedMarket, Signal, TradeRecord } from "../lib/types";
import { theme } from "../lib/theme";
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
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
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

const RSI_OVERBOUGHT = 70;
const RSI_OVERSOLD = 30;

type RsiZone = "overbought" | "oversold" | "neutral";

function rsiZone(rsi: number): RsiZone {
  if (rsi >= RSI_OVERBOUGHT) return "overbought";
  if (rsi <= RSI_OVERSOLD) return "oversold";
  return "neutral";
}

function rsiZoneColor(zone: RsiZone): string {
  if (zone === "overbought") return theme.warning;
  if (zone === "oversold") return theme.successMuted;
  return theme.textSubtle;
}

function formatMomentum5m(pct: number): string {
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
}

function PriceCard({
  symbol,
  ticker,
  rsi,
  momentum5mPct,
  distanceStrike,
  isActive,
}: {
  symbol: string;
  ticker: TickerData | undefined;
  rsi: number | null;
  momentum5mPct: number | null;
  /** Strike for % distance (open trade, scan/signals, or recent trades). */
  distanceStrike: number | null;
  isActive: boolean;
}) {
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
}

export default function CryptoPrices() {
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
  const columns = width >= 900 ? 3 : 2;
  const enabledScanPrefixes = new Set(
    cfg?.cryptoEventPrefixes?.length
      ? cfg.cryptoEventPrefixes
      : DEFAULT_CRYPTO_EVENT_PREFIXES,
  );
  const visibleProducts = useMemo(
    () => PRODUCTS.filter((p) => enabledScanPrefixes.has(`KX${p.symbol}`)),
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
}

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

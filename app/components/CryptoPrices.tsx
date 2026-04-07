import React, { useMemo } from "react";
import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import type { TickerData } from "../store/cryptoPricesSlice";

const PRODUCTS: { id: string; symbol: string }[] = [
  { id: "BTC-USD", symbol: "BTC" },
  { id: "ETH-USD", symbol: "ETH" },
  { id: "SOL-USD", symbol: "SOL" },
  { id: "XRP-USD", symbol: "XRP" },
  { id: "DOGE-USD", symbol: "DOGE" },
  { id: "BNB-USD", symbol: "BNB" },
  { id: "HYPE-USD", symbol: "HYPE" },
];

const SIX_DECIMAL_SYMBOLS = new Set(["XRP", "DOGE"]);

function formatPrice(price: number, symbol?: string): string {
  if (symbol && SIX_DECIMAL_SYMBOLS.has(symbol)) return price.toFixed(6);
  if (price >= 100) return price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (price >= 1) return price.toFixed(2);
  if (price >= 0.01) return price.toFixed(4);
  return price.toFixed(6);
}

function parseStrike(title: string): number | null {
  const m = title.match(/\$([\d,]+\.?\d*)/);
  if (!m) return null;
  const val = parseFloat(m[1].replace(/,/g, ""));
  return Number.isFinite(val) && val > 0 ? val : null;
}

function PriceCard({
  symbol,
  ticker,
  strike,
  isActive,
}: {
  symbol: string;
  ticker: TickerData | undefined;
  strike: number | null;
  isActive: boolean;
}) {
  const hasStrike = ticker && strike !== null;
  const distPct = hasStrike ? ((ticker.price - strike) / strike) * 100 : null;
  const up = distPct !== null ? distPct >= 0 : (ticker ? ticker.changePct >= 0 : true);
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
          <Text style={styles.price}>${formatPrice(ticker.price, symbol)}</Text>
          <Text style={[styles.change, { color: changeColor }]}>
            {distPct !== null
              ? `${distPct >= 0 ? "+" : ""}${distPct.toFixed(2)}% from strike`
              : `${ticker.changePct >= 0 ? "+" : ""}${ticker.changePct.toFixed(2)}% 24h`}
          </Text>
          {strike !== null ? (
            <View style={styles.rangeRow}>
              <Text style={styles.rangeLabel}>STRIKE</Text>
              <Text style={styles.rangeValue}> ${formatPrice(strike, symbol)}</Text>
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
  const trades = useSelector((s: RootState) => s.trades.trades);
  const positions = useSelector((s: RootState) => s.positions.positions);
  const { width } = useWindowDimensions();
  const columns = width >= 900 ? 3 : 2;

  const { strikeBySymbol, activeBySymbol } = useMemo(() => {
    const strikes: Record<string, number> = {};
    const active: Record<string, boolean> = {};
    const openTrades = trades
      .filter((t) => t.status === "open" || t.status === "partial")
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    for (const p of PRODUCTS) {
      const prefix = `KX${p.symbol}`;
      const hasOpenTrade = openTrades.some((t) => t.ticker.startsWith(prefix));
      const hasPosition = positions.some((pos) => pos.ticker.startsWith(prefix));
      active[p.symbol] = hasOpenTrade || hasPosition;
      const trade = openTrades.find((t) => t.ticker.startsWith(prefix));
      if (trade) {
        const strike = parseStrike(trade.title);
        if (strike !== null) strikes[p.symbol] = strike;
      }
    }
    return { strikeBySymbol: strikes, activeBySymbol: active };
  }, [trades, positions]);

  const rows: (typeof PRODUCTS)[] = [];
  for (let i = 0; i < PRODUCTS.length; i += columns) {
    rows.push(PRODUCTS.slice(i, i + columns));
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
                strike={strikeBySymbol[p.symbol] ?? null}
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

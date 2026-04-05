import React from "react";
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
];

const SIX_DECIMAL_SYMBOLS = new Set(["XRP", "DOGE"]);

function formatPrice(price: number, symbol?: string): string {
  if (symbol && SIX_DECIMAL_SYMBOLS.has(symbol)) return price.toFixed(6);
  if (price >= 100) return price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (price >= 1) return price.toFixed(2);
  if (price >= 0.01) return price.toFixed(4);
  return price.toFixed(6);
}

function PriceCard({ symbol, ticker }: { symbol: string; ticker: TickerData | undefined }) {
  const up = ticker ? ticker.changePct >= 0 : true;
  const changeColor = up ? "#10b981" : "#ef4444";

  return (
    <View style={styles.card}>
      <Text style={styles.symbol}>{symbol}</Text>

      {ticker ? (
        <>
          <Text style={styles.price}>${formatPrice(ticker.price, symbol)}</Text>
          <Text style={[styles.change, { color: changeColor }]}>
            {up ? "+" : ""}
            {ticker.changePct.toFixed(2)}%
          </Text>
          <View style={styles.rangeRow}>
            <Text style={styles.rangeLabel}>L</Text>
            <Text style={styles.rangeValue}>${formatPrice(ticker.low24h, symbol)}</Text>
            <Text style={styles.rangeSep}>/</Text>
            <Text style={styles.rangeLabel}>H</Text>
            <Text style={styles.rangeValue}>${formatPrice(ticker.high24h, symbol)}</Text>
          </View>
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
  const { width } = useWindowDimensions();
  const columns = width >= 900 ? 3 : 2;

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
              <PriceCard symbol={p.symbol} ticker={tickers[p.id]} />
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
  },
  symbol: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
    marginBottom: 4,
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

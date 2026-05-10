import React, { useCallback, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  ActivityIndicator,
} from "react-native";
import { useSelector } from "react-redux";
import { httpsCallable, type HttpsCallableResult } from "firebase/functions";
import type { RootState } from "../store/store";
import type { TickerData } from "../store/cryptoPricesSlice";
import { LIVE_PRICE_PRODUCTS } from "../lib/liveCryptoAssets";
import { DEFAULT_CRYPTO_EVENT_PREFIXES } from "../lib/scanMarkets";
import { formatPrice, parseStrike } from "./utils/cryptoPrices";
import { isOpenSectionTrade } from "./utils/tradeBlotter";
import type {
  ScannedMarket,
  Signal,
  TradeRecord,
  AiStrikePreviewResult,
} from "../lib/types";
import { functions } from "../lib/firebase";
import RollingNumber from "./RollingNumber";
import HapticPressable from "./HapticPressable";

const PRODUCTS = LIVE_PRICE_PRODUCTS;

type PreviewPayload = {
  command: "ai_preview_strike";
  signal: Signal;
  strikePrice?: number;
};

function latestDirectionalSignalForPrefix(
  kalshiPrefix: string,
  signals: Signal[],
): (Signal & { side: "yes" | "no" }) | null {
  const matches = signals.filter(
    (s) =>
      s.ticker.startsWith(kalshiPrefix) &&
      (s.side === "yes" || s.side === "no"),
  );
  if (matches.length === 0) return null;
  const sorted = [...matches].sort(
    (a, b) =>
      new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime(),
  );
  const top = sorted[0];
  return top.side === "yes" || top.side === "no"
    ? (top as Signal & { side: "yes" | "no" })
    : null;
}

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

type CardPredictState = {
  loading: boolean;
  error: string | null;
  result: AiStrikePreviewResult | null;
};

function PriceCard({
  symbol,
  ticker,
  distanceStrike,
  isActive,
  hasDirectionalSignal,
  predictState,
  onPredict,
}: {
  symbol: string;
  ticker: TickerData | undefined;
  /** Strike for % distance (open trade, scan/signals, or recent trades). */
  distanceStrike: number | null;
  isActive: boolean;
  hasDirectionalSignal: boolean;
  predictState: CardPredictState;
  onPredict: () => void;
}) {
  const hasDistanceStrike = ticker != null && distanceStrike !== null;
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

  const predictDisabled =
    predictState.loading || !hasDirectionalSignal || ticker == null;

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

      <HapticPressable
        style={[styles.predictBtn, predictDisabled && styles.predictBtnDisabled]}
        onPress={onPredict}
        disabled={predictDisabled}
      >
        {predictState.loading ? (
          <ActivityIndicator color="#e5e7eb" size="small" />
        ) : (
          <Text style={styles.predictBtnText}>Predict</Text>
        )}
      </HapticPressable>
      {!hasDirectionalSignal && ticker ? (
        <Text style={styles.predictHint}>Need a YES/NO signal for this series</Text>
      ) : null}
      {predictState.error ? (
        <Text style={styles.predictErr}>{predictState.error}</Text>
      ) : null}
      {predictState.result && predictState.result.ok ? (
        <View style={styles.predictOut}>
          <Text style={styles.predictOutLine}>
            p(win) {(predictState.result.prediction.aiPredWinProb * 100).toFixed(1)}% ·
            conf {(predictState.result.prediction.aiPredConfidence * 100).toFixed(1)}% ·{" "}
            {predictState.result.prediction.aiPredLabel.toUpperCase()}
          </Text>
          <Text style={styles.predictOutLine}>
            Δ% {predictState.result.entrySpotVsStrikePct >= 0 ? "+" : ""}
            {predictState.result.entrySpotVsStrikePct.toFixed(2)} · spot{" "}
            {predictState.result.spotPrice.toFixed(4)}
          </Text>
          <Text style={styles.predictOutMeta} numberOfLines={1}>
            {predictState.result.prediction.aiModelVersion}
          </Text>
        </View>
      ) : null}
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
        distanceStrikeBySymbol: distanceStrikes,
        activeBySymbol: active,
      };
    }, [trades, positions, scannedMarkets, signals, visibleProducts]);

  const [predictBySymbol, setPredictBySymbol] = useState<
    Record<string, CardPredictState>
  >({});

  const runPredict = useCallback(
    async (symbol: string) => {
      const prefix = `KX${symbol}`;
      const sig = latestDirectionalSignalForPrefix(prefix, signals);
      if (!sig) {
        setPredictBySymbol((prev) => ({
          ...prev,
          [symbol]: {
            loading: false,
            error: "No directional signal for this asset yet.",
            result: null,
          },
        }));
        return;
      }
      const strikeFromCard = distanceStrikeBySymbol[symbol];
      setPredictBySymbol((prev) => ({
        ...prev,
        [symbol]: { loading: true, error: null, result: null },
      }));
      try {
        const fn = httpsCallable<PreviewPayload, AiStrikePreviewResult>(
          functions,
          "commandHandler",
        );
        const res: HttpsCallableResult<AiStrikePreviewResult> = await fn({
          command: "ai_preview_strike",
          signal: sig,
          ...(strikeFromCard != null && Number.isFinite(strikeFromCard)
            ? { strikePrice: strikeFromCard }
            : {}),
        });
        const data = res.data;
        if (!data || typeof data !== "object") {
          setPredictBySymbol((prev) => ({
            ...prev,
            [symbol]: {
              loading: false,
              error: "Empty response from server.",
              result: null,
            },
          }));
          return;
        }
        if ("ok" in data && data.ok === false) {
          setPredictBySymbol((prev) => ({
            ...prev,
            [symbol]: {
              loading: false,
              error: data.error,
              result: data,
            },
          }));
          return;
        }
        setPredictBySymbol((prev) => ({
          ...prev,
          [symbol]: { loading: false, error: null, result: data },
        }));
      } catch (e) {
        const msg =
          e && typeof e === "object" && "message" in e
            ? String((e as { message: unknown }).message)
            : String(e);
        setPredictBySymbol((prev) => ({
          ...prev,
          [symbol]: { loading: false, error: msg, result: null },
        }));
      }
    },
    [signals, distanceStrikeBySymbol],
  );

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
          {row.map((p) => {
            const prefix = `KX${p.symbol}`;
            const hasSig = latestDirectionalSignalForPrefix(prefix, signals) != null;
            const st = predictBySymbol[p.symbol] ?? {
              loading: false,
              error: null,
              result: null,
            };
            return (
              <View key={p.id} style={styles.cell}>
                <PriceCard
                  symbol={p.symbol}
                  ticker={tickers[p.id]}
                  distanceStrike={
                    distanceStrikeBySymbol[p.symbol] ?? null
                  }
                  isActive={activeBySymbol[p.symbol] ?? false}
                  hasDirectionalSignal={hasSig}
                  predictState={st}
                  onPredict={() => runPredict(p.symbol)}
                />
              </View>
            );
          })}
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
  predictBtn: {
    marginTop: 8,
    backgroundColor: "#2563eb",
    paddingVertical: 6,
    borderRadius: 4,
    alignItems: "center",
  },
  predictBtnDisabled: {
    opacity: 0.45,
  },
  predictBtnText: {
    color: "#fff",
    fontWeight: "700",
    fontFamily: "monospace",
    fontSize: 10,
  },
  predictHint: {
    marginTop: 4,
    color: "#6b7280",
    fontSize: 8,
    fontFamily: "monospace",
  },
  predictErr: {
    marginTop: 6,
    color: "#f87171",
    fontSize: 9,
    fontFamily: "monospace",
  },
  predictOut: {
    marginTop: 8,
    padding: 8,
    backgroundColor: "#0f172a",
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  predictOutLine: {
    color: "#d1d5db",
    fontSize: 9,
    fontFamily: "monospace",
    lineHeight: 14,
  },
  predictOutMeta: {
    marginTop: 4,
    color: "#6b7280",
    fontSize: 8,
    fontFamily: "monospace",
  },
});

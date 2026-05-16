import React, { useMemo } from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import type { TradeRecord } from "../../utils/types";
import { LIVE_CRYPTO_ASSETS } from "../../utils/liveCryptoAssets";
import { theme } from "../../utils/theme";

/** True when `prefix` is a Kalshi series/event root for this ticker (not a longer ticker’s prefix). */
function kalshiPrefixMatchesTicker(ticker: string, prefix: string): boolean {
  if (!ticker.startsWith(prefix)) return false;
  if (ticker.length === prefix.length) return true;
  const rest = ticker.slice(prefix.length);
  return rest.startsWith("15M") || rest.startsWith("-");
}

/** Short symbol for table (e.g. `KXXRP15M-…` → `XRP`). */
function assetSymbolFromKalshiTicker(ticker: string): string {
  const sorted = [...LIVE_CRYPTO_ASSETS].sort(
    (a, b) => b.kalshiPrefix.length - a.kalshiPrefix.length,
  );
  for (const a of sorted) {
    if (kalshiPrefixMatchesTicker(ticker, a.kalshiPrefix)) {
      return a.symbol;
    }
  }
  const head = ticker.split("-")[0] ?? ticker;
  return head.length > 12 ? `${head.slice(0, 11)}…` : head;
}

function parseTimeMs(s: string | null | undefined): number {
  if (!s?.trim()) return 0;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
}

function fmtMoney(n: number) {
  return `${n >= 0 ? "" : "−"}$${Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** e.g. `5/8 6:18AM` (local time). */
function fmtShortDate(iso: string | null | undefined) {
  if (!iso?.trim()) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso.slice(0, 10);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  let h24 = d.getHours();
  const min = d.getMinutes();
  const am = h24 < 12 ? "AM" : "PM";
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  const minStr = min.toString().padStart(2, "0");
  return `${month}/${day} ${h12}:${minStr}${am}`;
}

function fmtPctPoints(n: number | undefined) {
  if (n === undefined || !Number.isFinite(n)) return "—";
  return `${n.toFixed(1)}pp`;
}

function fmtProb(n: number | undefined) {
  if (n === undefined || !Number.isFinite(n)) return "—";
  return `${(n * 100).toFixed(0)}%`;
}

function fmtSpread(n: number | undefined) {
  if (n === undefined || !Number.isFinite(n)) return "—";
  return n.toFixed(3);
}

function fmtNum(n: number | undefined, digits = 2) {
  if (n === undefined || !Number.isFinite(n)) return "—";
  return n.toFixed(digits);
}

function primarySide(t: TradeRecord): "YES" | "NO" {
  return (t.yesContracts ?? 0) >= (t.noContracts ?? 0) ? "YES" : "NO";
}

function primaryPrice(t: TradeRecord): number {
  return primarySide(t) === "YES" ? t.yesPrice : t.noPrice;
}

function lastLosses(trades: TradeRecord[], limit: number): TradeRecord[] {
  const losses = trades.filter(
    (t) => t.status === "settled" && t.pnl != null && t.pnl < 0,
  );
  losses.sort((a, b) => {
    const tb = parseTimeMs(b.settledAt) || parseTimeMs(b.createdAt);
    const ta = parseTimeMs(a.settledAt) || parseTimeMs(a.createdAt);
    return tb - ta;
  });
  return losses.slice(0, limit);
}

export default function RecentLossesDiagnosticsSection({
  trades,
  isPartialDataset,
  limit = 10,
}: {
  trades: TradeRecord[];
  isPartialDataset: boolean;
  limit?: number;
}) {
  const rows = useMemo(() => lastLosses(trades, limit), [trades, limit]);

  return (
    <CollapsibleSection
      title={`Last ${limit} losses (diagnostics)`}
      headerRight={
        isPartialDataset ? (
          <Text style={styles.partialHint}>partial list</Text>
        ) : null
      }
    >
      {isPartialDataset ? (
        <Text style={styles.hint}>
          Showing losses from the trades loaded in the app. Tap refresh in
          Analytics above to load full history for a complete recent-loss view.
        </Text>
      ) : null}
      {rows.length === 0 ? (
        <Text style={styles.muted}>
          No settled losses in the current dataset.
        </Text>
      ) : (
        <ScrollView
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator
          style={styles.hScroll}
        >
          <View style={styles.table}>
            <View style={styles.headerRow}>
              <Text style={[styles.th, styles.colSettled]}>Settled</Text>
              <Text style={[styles.th, styles.colTicker]}>Ticker</Text>
              <Text style={[styles.th, styles.colNarrow]}>Side</Text>
              <Text style={[styles.th, styles.colPnl]}>PnL</Text>
              <Text style={[styles.th, styles.colEntry]}>Entry</Text>
              <Text style={[styles.th, styles.colPx]}>Px</Text>
              <Text style={[styles.th, styles.colEdge]}>Edge</Text>
              <Text style={[styles.th, styles.colSpread]}>Cmb spr</Text>
              <Text style={[styles.th, styles.colSpread]}>Dir spr</Text>
              <Text style={[styles.th, styles.colStrike]}>Spot−str</Text>
              <Text style={[styles.th, styles.colTrend]}>Trend</Text>
              <Text style={[styles.th, styles.colMicro]}>Disp</Text>
              <Text style={[styles.th, styles.colMicro]}>Vol</Text>
              <Text style={[styles.th, styles.colAi]}>AI p</Text>
              <Text style={[styles.th, styles.colAiLbl]}>AI</Text>
              <Text style={[styles.th, styles.colWhy]}>Strategy / reason</Text>
            </View>
            {rows.map((t) => {
              const side = primarySide(t);
              const px = primaryPrice(t);
              const hasTrend =
                t.sizingStrength != null ||
                t.entryTrendUpStrength != null ||
                t.entryTrendDownStrength != null;
              const trendVal = hasTrend
                ? (t.sizingStrength ??
                  Math.max(
                    t.entryTrendUpStrength ?? 0,
                    t.entryTrendDownStrength ?? 0,
                  ))
                : null;
              const trendShow =
                trendVal != null && Number.isFinite(trendVal)
                  ? fmtNum(trendVal, 2)
                  : "—";
              return (
                <View key={t.id} style={styles.dataRow}>
                  <Text style={[styles.td, styles.colSettled]}>
                    {fmtShortDate(t.settledAt)}
                  </Text>
                  <Text style={[styles.td, styles.colTicker]} numberOfLines={1}>
                    {assetSymbolFromKalshiTicker(t.ticker)}
                  </Text>
                  <Text style={[styles.td, styles.colNarrow]}>{side}</Text>
                  <Text style={[styles.td, styles.colPnl, styles.lossPnl]}>
                    {fmtMoney(t.pnl ?? 0)}
                  </Text>
                  <Text style={[styles.td, styles.colEntry]}>
                    {fmtShortDate(t.createdAt)}
                  </Text>
                  <Text style={[styles.td, styles.colPx]}>{px.toFixed(2)}</Text>
                  <Text style={[styles.td, styles.colEdge]}>
                    {fmtPctPoints(t.edgePct)}
                  </Text>
                  <Text style={[styles.td, styles.colSpread]}>
                    {fmtSpread(t.combinedSpreadAtEntry)}
                  </Text>
                  <Text style={[styles.td, styles.colSpread]}>
                    {fmtSpread(t.directionalSpreadAtEntry)}
                  </Text>
                  <Text style={[styles.td, styles.colStrike]}>
                    {fmtNum(t.entrySpotVsStrikePct, 1)}
                  </Text>
                  <Text style={[styles.td, styles.colTrend]}>{trendShow}</Text>
                  <Text style={[styles.td, styles.colMicro]}>
                    {fmtNum(t.entryTrendDisplacement, 3)}
                  </Text>
                  <Text style={[styles.td, styles.colMicro]}>
                    {fmtNum(t.entryTrendVolatility, 3)}
                  </Text>
                  <Text style={[styles.td, styles.colAi]}>
                    {fmtProb(t.aiPredWinProb)}
                  </Text>
                  <Text style={[styles.td, styles.colAiLbl]}>
                    {t.aiPredLabel ?? "—"}
                  </Text>
                  <Text style={[styles.td, styles.colWhy]} numberOfLines={3}>
                    {[t.strategy, t.entryReason].filter(Boolean).join(" · ") ||
                      "—"}
                  </Text>
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
      <Text style={styles.footerNote}>
        Cmb / Dir spr = combined vs directional implied spread at entry (Kalshi
        dollars). Spot−str = entrySpotVsStrikePct (% points). Trend = sizing
        strength or max of YES/NO trend scores when present.
      </Text>
    </CollapsibleSection>
  );
}

const styles = StyleSheet.create({
  partialHint: {
    color: theme.warningBright,
    fontSize: 11,
    fontFamily: "monospace",
    marginRight: 4,
  },
  hint: {
    color: theme.textMuted,
    fontSize: 12,
    marginBottom: 10,
    lineHeight: 18,
  },
  muted: {
    color: theme.textSubtle,
    fontSize: 13,
  },
  hScroll: {
    marginHorizontal: -4,
  },
  table: {
    borderWidth: 1,
    borderColor: theme.borderStrong,
    borderRadius: theme.radiusCard,
    overflow: "hidden",
    minWidth: 900,
  },
  headerRow: {
    flexDirection: "row",
    backgroundColor: theme.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.borderStrong,
  },
  dataRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    backgroundColor: theme.cardInset,
  },
  th: {
    color: theme.textMuted,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
    paddingVertical: 8,
    paddingHorizontal: 6,
    textTransform: "uppercase",
  },
  td: {
    color: theme.textPrimary,
    fontSize: 11,
    fontFamily: "monospace",
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignSelf: "center",
  },
  lossPnl: {
    color: theme.errorSoft,
  },
  colSettled: { width: 100 },
  colTicker: { width: 56 },
  colNarrow: { width: 44 },
  colEdge: { width: 56 },
  colPnl: { width: 72 },
  colEntry: { width: 100 },
  colPx: { width: 44 },
  colSpread: { width: 64 },
  colStrike: { width: 56 },
  colTrend: { width: 44 },
  colMicro: { width: 52 },
  colAi: { width: 44 },
  colAiLbl: { width: 40 },
  colWhy: { width: 200, flexGrow: 1 },
  footerNote: {
    marginTop: 10,
    color: theme.textSubtle,
    fontSize: 10,
    lineHeight: 14,
    fontFamily: "monospace",
  },
});

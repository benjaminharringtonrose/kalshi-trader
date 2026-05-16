import type { ScannedMarket, Signal, TradeRecord } from "../../utils/types";
import { theme } from "../../utils/theme";
import { RSI_OVERSOLD, RSI_OVERBOUGHT } from "./constants";
import type { RsiZone } from "./types";

/** Best-effort strike from scan/signals when there is no open/partial trade (for inactive cards). */
export const referenceStrikeFromScan = (
  kalshiPrefix: string,
  scanned: ScannedMarket[],
  signals: Signal[],
): number | null => {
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
};

/**
 * When scan/signals are empty (e.g. restricted entry hours clear `scannedMarkets`),
 * still show % from strike using the most recent trade for this series.
 */
export const referenceStrikeFromRecentTrades = (
  kalshiPrefix: string,
  trades: TradeRecord[],
): number | null => {
  const matching = trades.filter((t) => t.ticker.startsWith(kalshiPrefix));
  const sorted = [...matching].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  for (const t of sorted) {
    const k = parseStrike(t.title);
    if (k !== null) return k;
  }
  return null;
};

export const referenceStrikeForDistance = (
  prefix: string,
  scanned: ScannedMarket[],
  signals: Signal[],
  trades: TradeRecord[],
): number | null => {
  const fromScan = referenceStrikeFromScan(prefix, scanned, signals);
  if (fromScan !== null) return fromScan;
  return referenceStrikeFromRecentTrades(prefix, trades);
};

export const rsiZone = (rsi: number): RsiZone => {
  if (rsi >= RSI_OVERBOUGHT) return "overbought";
  if (rsi <= RSI_OVERSOLD) return "oversold";
  return "neutral";
};

export const rsiZoneColor = (zone: RsiZone): string => {
  if (zone === "overbought") return theme.warning;
  if (zone === "oversold") return theme.successMuted;
  return theme.textSubtle;
};

export const formatMomentum5m = (pct: number): string =>
  `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;

export const chunkIntoRows = <T>(items: T[], columns: number): T[][] => {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
};

const SYMBOL_DECIMALS: Record<string, number> = {
  XRP: 4,
  DOGE: 6,
};

export function formatPrice(price: number, symbol?: string): string {
  if (symbol && symbol in SYMBOL_DECIMALS) {
    return price.toFixed(SYMBOL_DECIMALS[symbol]);
  }
  if (price >= 100)
    return price.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  if (price >= 1) return price.toFixed(2);
  if (price >= 0.01) return price.toFixed(4);
  return price.toFixed(6);
}

export function parseStrike(title: string): number | null {
  const m = title.match(/\$([\d,]+\.?\d*)/);
  if (!m) return null;
  const val = parseFloat(m[1].replace(/,/g, ""));
  return Number.isFinite(val) && val > 0 ? val : null;
}

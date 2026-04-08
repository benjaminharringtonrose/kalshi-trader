import { LIVE_CRYPTO_ASSETS } from "./liveCryptoAssets";

/** Kalshi prefixes shown in controls (same set as live prices). */
export const SCAN_MARKET_ROWS: { prefix: string; label: string }[] =
  LIVE_CRYPTO_ASSETS.map((a) => ({
    prefix: a.kalshiPrefix,
    label: a.label,
  }));

export const DEFAULT_CRYPTO_EVENT_PREFIXES = SCAN_MARKET_ROWS.map(
  (r) => r.prefix,
);

/** Canonical order, only prefixes present in `enabledSet`. */
export function normalizeCryptoPrefixes(enabled: Iterable<string>): string[] {
  const set = new Set(enabled);
  return SCAN_MARKET_ROWS.map((r) => r.prefix).filter((p) => set.has(p));
}

export function cryptoPrefixesEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

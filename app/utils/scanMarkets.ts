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

/** Default spot-move push watch list (matches `SPOT_MOVE_PUSH_WATCH_PREFIXES` env). */
export const DEFAULT_SPOT_MOVE_PUSH_WATCH_PREFIXES: string[] = [
  "KXBTC",
  "KXETH",
  "KXSOL",
  "KXXRP",
  "KXDOGE",
];

export const DEFAULT_SPOT_MOVE_MIN_MOVE_PCT = 0.3;

export function buildDefaultSpotMoveMinMovePctByPrefix(
  fallbackPct = DEFAULT_SPOT_MOVE_MIN_MOVE_PCT,
): Record<string, number> {
  return Object.fromEntries(
    SCAN_MARKET_ROWS.map(({ prefix }) => [prefix, fallbackPct]),
  );
}

export function normalizeSpotMoveMinMovePctByPrefix(
  map: Record<string, number> | undefined,
  fallbackPct = DEFAULT_SPOT_MOVE_MIN_MOVE_PCT,
): Record<string, number> {
  const out = buildDefaultSpotMoveMinMovePctByPrefix(fallbackPct);
  if (!map) return out;
  for (const { prefix } of SCAN_MARKET_ROWS) {
    const v = map[prefix];
    if (Number.isFinite(v)) {
      out[prefix] = Math.min(10, Math.max(0.1, v));
    }
  }
  return out;
}

export function spotMoveMinMovePctByPrefixEqual(
  a: Record<string, number>,
  b: Record<string, number>,
): boolean {
  return SCAN_MARKET_ROWS.every(({ prefix }) => a[prefix] === b[prefix]);
}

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

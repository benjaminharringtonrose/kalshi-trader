/**
 * Single source for “live prices” tickers and Kalshi scan prefixes.
 * Edit this list to add/remove markets (dashboard scan toggles follow it).
 */
export const LIVE_CRYPTO_ASSETS = [
  { coinbaseId: "BTC-USD", symbol: "BTC", kalshiPrefix: "KXBTC", label: "Bitcoin" },
  { coinbaseId: "ETH-USD", symbol: "ETH", kalshiPrefix: "KXETH", label: "Ethereum" },
  { coinbaseId: "SOL-USD", symbol: "SOL", kalshiPrefix: "KXSOL", label: "Solana" },
  { coinbaseId: "XRP-USD", symbol: "XRP", kalshiPrefix: "KXXRP", label: "XRP" },
  { coinbaseId: "DOGE-USD", symbol: "DOGE", kalshiPrefix: "KXDOGE", label: "Dogecoin" },
  { coinbaseId: "BNB-USD", symbol: "BNB", kalshiPrefix: "KXBNB", label: "BNB" },
  { coinbaseId: "HYPE-USD", symbol: "HYPE", kalshiPrefix: "KXHYPE", label: "Hyperliquid" },
] as const;

export type LiveCryptoAsset = (typeof LIVE_CRYPTO_ASSETS)[number];

export function getLiveCryptoAssetBySymbol(
  symbol: string,
): LiveCryptoAsset | undefined {
  return LIVE_CRYPTO_ASSETS.find((a) => a.symbol === symbol);
}

/** True when `prefix` is a Kalshi series/event root for this ticker (not a longer ticker’s prefix). */
export function kalshiPrefixMatchesTicker(
  ticker: string,
  prefix: string,
): boolean {
  if (!ticker.startsWith(prefix)) return false;
  if (ticker.length === prefix.length) return true;
  const rest = ticker.slice(prefix.length);
  return rest.startsWith("15M") || rest.startsWith("-");
}

/** Asset scan prefix (e.g. `KXBTC`) for a Kalshi market ticker, or null if unknown. */
export function kalshiPrefixForTicker(ticker: string): string | null {
  const normalized = ticker.trim().toUpperCase();
  if (!normalized) return null;
  const sorted = [...LIVE_CRYPTO_ASSETS].sort(
    (a, b) => b.kalshiPrefix.length - a.kalshiPrefix.length,
  );
  for (const asset of sorted) {
    if (normalized.startsWith(asset.kalshiPrefix)) {
      return asset.kalshiPrefix;
    }
  }
  return null;
}

/** Short symbol for display (e.g. `KXXRP15M-…` → `XRP`). */
export function liveCryptoSymbolFromKalshiTicker(ticker: string): string {
  const prefix = kalshiPrefixForTicker(ticker);
  if (prefix) {
    const asset = LIVE_CRYPTO_ASSETS.find((a) => a.kalshiPrefix === prefix);
    if (asset) return asset.symbol;
  }
  const head = ticker.split("-")[0] ?? ticker;
  return head.length > 12 ? `${head.slice(0, 11)}…` : head;
}

/** For `CryptoPrices` cards (Coinbase websocket + display symbol). */
export const LIVE_PRICE_PRODUCTS: { id: string; symbol: string }[] =
  LIVE_CRYPTO_ASSETS.map((a) => ({ id: a.coinbaseId, symbol: a.symbol }));

/** Coinbase ticker channel product ids (websocket subscribe list). */
export const LIVE_COINBASE_PRODUCT_IDS: string[] = LIVE_CRYPTO_ASSETS.map(
  (a) => a.coinbaseId,
);

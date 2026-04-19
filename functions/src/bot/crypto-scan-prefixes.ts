/**
 * Kalshi crypto prefixes used for default market discovery.
 * Keep in sync with `app/lib/liveCryptoAssets.ts` (live prices + scan toggles).
 */
export const DEFAULT_CRYPTO_EVENT_PREFIXES: readonly string[] = [
  "KXBTC",
  "KXETH",
  "KXSOL",
  "KXXRP",
  "KXDOGE",
  "KXBNB",
  "KXHYPE",
];

export const CRYPTO_PREFIX_LABELS: Record<string, string> = {
  KXBTC: "Bitcoin",
  KXETH: "Ethereum",
  KXSOL: "Solana",
  KXXRP: "XRP",
  KXDOGE: "Dogecoin",
  KXBNB: "BNB",
  KXHYPE: "Hyperliquid",
};

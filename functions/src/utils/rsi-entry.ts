/** True for Kalshi 15m crypto event tickers (e.g. `KXBTC15M-…`). */
export function isKalshi15mCryptoTicker(ticker: string): boolean {
  const eventTicker = ticker.split("-")[0] ?? ticker;
  return eventTicker.toUpperCase().includes("15M");
}

/** YES-side RSI exhaustion cap: stricter on 15m crypto when configured. */
export function yesRsiExhaustionMaxForTicker(
  ticker: string,
  rsiExhaustionMaxEntry: number,
  rsiExhaustionMaxEntry15mYes: number,
): number {
  if (isKalshi15mCryptoTicker(ticker) && rsiExhaustionMaxEntry15mYes > 0) {
    return rsiExhaustionMaxEntry15mYes;
  }
  return rsiExhaustionMaxEntry;
}

/** Side-aligned Coinbase spot momentum (% over recent 1m window). */
export function directionalSpotMomentumPct(
  raw: number | undefined,
  side: "yes" | "no",
): number {
  if (!Number.isFinite(raw)) return 0;
  return side === "yes" ? (raw as number) : -(raw as number);
}

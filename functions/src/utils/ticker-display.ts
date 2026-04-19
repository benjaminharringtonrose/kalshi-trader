function stripLeadingZeroHour(hh: string): string {
  const n = Number(hh);
  if (!Number.isFinite(n)) return hh;
  return String(n);
}

/**
 * Convert tickers like KXSOL15M-26APR070845-45 to "SOL 08:45".
 * Falls back to original ticker if parsing fails.
 */
export function formatTickerShortPadded(ticker: string): string {
  const m = /^KX([A-Z]+)\d+[Mm]-\d{2}[A-Z]{3}\d{2}(\d{2})(\d{2})-/.exec(ticker);
  if (!m) return ticker;
  const symbol = m[1];
  const hh = m[2];
  const mm = m[3];
  return `${symbol} ${hh}:${mm}`;
}

/**
 * Convert tickers like KXSOL15M-26APR070845-45 to "SOL 8:45".
 * Falls back to original ticker if parsing fails.
 */
export function formatTickerShort(ticker: string): string {
  const m = /^KX([A-Z]+)\d+[Mm]-\d{2}[A-Z]{3}\d{2}(\d{2})(\d{2})-/.exec(ticker);
  if (!m) return ticker;
  const symbol = m[1];
  const hh = stripLeadingZeroHour(m[2]);
  const mm = m[3];
  return `${symbol} ${hh}:${mm}`;
}

/**
 * Short asset label for alerts, e.g. KXETH15M-26APR072030-30 → ETH.
 * Matches TradeBlotter-style stripping: drop KX, then drop from first digit.
 */
export function formatTickerAssetAbbrev(ticker: string): string {
  const tail = ticker.replace(/^KX/i, "");
  const abbrev = tail.replace(/\d.*$/, "").trim();
  return abbrev.length > 0 ? abbrev : ticker;
}

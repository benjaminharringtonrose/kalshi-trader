import type { CandleClose } from "./coinbaseRsi";

export type CoinbaseGranularitySec = 60 | 300 | 900 | 3600 | 21600 | 86400;

/** Public Coinbase Exchange REST candles (no auth). */
export async function fetchCoinbaseCandles(
  productId: string,
  granularitySec: CoinbaseGranularitySec,
  startSec: number,
  endSec: number,
): Promise<CandleClose[]> {
  const url =
    `https://api.exchange.coinbase.com/products/${encodeURIComponent(productId)}` +
    `/candles?granularity=${granularitySec}&start=${startSec}&end=${endSec}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const raw = (await res.json()) as number[][];
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => ({
      start: row[0] ?? 0,
      close: row[4] ?? 0,
    }))
    .filter((c) => Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.start - b.start);
}

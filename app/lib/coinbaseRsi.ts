/** 1m candle close series (oldest → newest), aligned with backend `computeRSI`. */
export interface CandleClose {
  start: number;
  close: number;
}

const MAX_CANDLE_BUFFER = 25;

/** Insert or update a 1m bar (Coinbase WS + REST). */
export function upsertCandleBuffer(
  buffer: CandleClose[],
  candle: CandleClose,
): CandleClose[] {
  const next = buffer.filter((c) => c.start !== candle.start);
  next.push(candle);
  next.sort((a, b) => a.start - b.start);
  if (next.length > MAX_CANDLE_BUFFER) {
    return next.slice(-MAX_CANDLE_BUFFER);
  }
  return next;
}

export function seedCandleBuffer(candles: CandleClose[]): CandleClose[] {
  return candles.slice(-MAX_CANDLE_BUFFER);
}

/** Unix seconds at the start of the current 1m bar (Coinbase candle `time`). */
export function current1mCandleStartSec(
  nowSec = Math.floor(Date.now() / 1000),
): number {
  return Math.floor(nowSec / 60) * 60;
}

/** Refresh the in-progress minute with the live ticker price before recomputing RSI. */
export function upsertLiveMinuteClose(
  buffer: CandleClose[],
  price: number,
): CandleClose[] {
  if (!Number.isFinite(price) || price <= 0) return buffer;
  return upsertCandleBuffer(buffer, {
    start: current1mCandleStartSec(),
    close: price,
  });
}

/** Minutes of 1m closes for dashboard spot momentum (close → close). */
export const SPOT_MOMENTUM_5M_LOOKBACK = 5;

/** % change from close `lookback` minutes ago to latest close (includes live minute). */
export function computeSpotMomentum5mPct(
  candles: CandleClose[],
  lookback: number = SPOT_MOMENTUM_5M_LOOKBACK,
): number | null {
  if (candles.length < lookback + 1) return null;
  const past = candles[candles.length - 1 - lookback]!.close;
  const current = candles[candles.length - 1]!.close;
  if (!Number.isFinite(past) || past <= 0 || !Number.isFinite(current)) {
    return null;
  }
  return ((current - past) / past) * 100;
}

export function computeRsiFromCloses(
  candles: CandleClose[],
  period: number = 14,
): number {
  if (candles.length < period + 1) return 50;
  const changes: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    changes.push(candles[i]!.close - candles[i - 1]!.close);
  }
  const recent = changes.slice(-period);
  let avgGain = 0;
  let avgLoss = 0;
  for (const c of recent) {
    if (c > 0) avgGain += c;
    else avgLoss += Math.abs(c);
  }
  avgGain /= period;
  avgLoss /= period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/** Public Coinbase Exchange REST (no auth); same 1m window as backend spot snapshots. */
export async function fetchCoinbase1mCandles(
  productId: string,
  count: number = 20,
): Promise<CandleClose[]> {
  const now = Math.floor(Date.now() / 1000);
  const start = now - count * 60 - 60;
  const url =
    `https://api.exchange.coinbase.com/products/${encodeURIComponent(productId)}` +
    `/candles?granularity=60&start=${start}&end=${now}`;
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

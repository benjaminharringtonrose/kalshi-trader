/** Rolling spot samples for dashboard mini charts (oldest → newest). */
export type SparklineSample = {
  t: number;
  price: number;
};

export const SPARKLINE_LOOKBACK_MS = 30 * 60 * 1000;

/** Min spacing between live ticker samples (WS can fire many times per second). */
export const SPARKLINE_SAMPLE_MIN_MS = 1_000;

export const SPARKLINE_MAX_POINTS = 240;

export function trimSparklineSamples(
  samples: SparklineSample[],
  nowMs = Date.now(),
): SparklineSample[] {
  const cutoff = nowMs - SPARKLINE_LOOKBACK_MS;
  let next = samples.filter((s) => s.t >= cutoff);
  if (next.length > SPARKLINE_MAX_POINTS) {
    next = next.slice(-SPARKLINE_MAX_POINTS);
  }
  return next;
}

export function appendSparklineSample(
  samples: SparklineSample[],
  price: number,
  nowMs = Date.now(),
  minIntervalMs = SPARKLINE_SAMPLE_MIN_MS,
): SparklineSample[] {
  if (!Number.isFinite(price) || price <= 0) return samples;
  const trimmed = trimSparklineSamples(samples, nowMs);
  const last = trimmed[trimmed.length - 1];
  if (last != null && nowMs - last.t < minIntervalMs) {
    return trimmed.map((s, i) =>
      i === trimmed.length - 1 ? { t: nowMs, price } : s,
    );
  }
  return trimSparklineSamples([...trimmed, { t: nowMs, price }], nowMs);
}

export function upsertSparklineMinute(
  samples: SparklineSample[],
  minuteStartMs: number,
  price: number,
  nowMs = Date.now(),
): SparklineSample[] {
  if (!Number.isFinite(price) || price <= 0) return samples;
  const trimmed = trimSparklineSamples(samples, nowMs);
  const without = trimmed.filter((s) => s.t !== minuteStartMs);
  return trimSparklineSamples(
    [...without, { t: minuteStartMs, price }].sort((a, b) => a.t - b.t),
    nowMs,
  );
}

export function seedSparklineFromCandles(
  candles: { start: number; close: number }[],
  nowMs = Date.now(),
): SparklineSample[] {
  const cutoff = nowMs - SPARKLINE_LOOKBACK_MS;
  return trimSparklineSamples(
    candles
      .filter((c) => c.start * 1000 >= cutoff && Number.isFinite(c.close) && c.close > 0)
      .map((c) => ({ t: c.start * 1000, price: c.close })),
    nowMs,
  );
}

export function sparklinePrices(samples: SparklineSample[]): number[] {
  return samples.map((s) => s.price);
}

/** Net change over the visible window (last − first). */
export function sparklineNetChange(samples: SparklineSample[]): number | null {
  if (samples.length < 2) return null;
  return samples[samples.length - 1]!.price - samples[0]!.price;
}

import { createLogger } from "../utils/logger";

const log = createLogger("kalshi-rate-limit");

/** Shared min gap between Kalshi REST calls (markets, settlements, etc.). */
export const KALSHI_REST_MIN_INTERVAL_MS = 200;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRateLimitedError(err: unknown): boolean {
  if (err && typeof err === "object" && "response" in err) {
    const status = (err as { response?: { status?: number } }).response?.status;
    if (status === 429) return true;
  }
  if (err instanceof Error && err.message.includes("429")) return true;
  return false;
}

export function retryAfterMsFromError(err: unknown): number | null {
  if (!err || typeof err !== "object" || !("response" in err)) return null;
  const headers = (
    err as { response?: { headers?: Record<string, unknown> } }
  ).response?.headers;
  if (!headers) return null;
  const raw =
    headers["retry-after"] ?? headers["Retry-After"] ?? headers["retry_after"];
  if (raw === undefined || raw === null) return null;
  const sec = parseInt(String(raw), 10);
  if (Number.isNaN(sec) || sec < 0) return null;
  return sec * 1000;
}

/** Serializes Kalshi HTTP calls with a minimum gap between request starts. */
export function createApiThrottle(minIntervalMs: number): <T>(
  fn: () => Promise<T>,
) => Promise<T> {
  let nextSlot = 0;

  return async function runThrottled<T>(fn: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const wait = Math.max(0, nextSlot - now);
    if (wait > 0) await sleep(wait);
    try {
      return await fn();
    } finally {
      nextSlot = Date.now() + minIntervalMs;
    }
  };
}

export const throttleKalshiRest = createApiThrottle(KALSHI_REST_MIN_INTERVAL_MS);

export type WithRateLimitRetriesOptions = {
  maxRetries?: number;
  throttle?: <T>(fn: () => Promise<T>) => Promise<T>;
};

/**
 * Runs `fn` with optional throttle + exponential-style backoff on HTTP 429.
 */
export async function withRateLimitRetries<T>(
  label: string,
  fn: () => Promise<T>,
  options?: WithRateLimitRetriesOptions,
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 5;
  const throttle = options?.throttle ?? ((f) => f());

  for (let attempt = 0; ; attempt++) {
    try {
      return await throttle(fn);
    } catch (err) {
      if (!isRateLimitedError(err) || attempt >= maxRetries) throw err;
      const waitMs = retryAfterMsFromError(err) ?? 2_000 * (attempt + 1);
      log.warn(`${label} rate limited — backing off`, { waitMs, attempt });
      await sleep(waitMs);
    }
  }
}

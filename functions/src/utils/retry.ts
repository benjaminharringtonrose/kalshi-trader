import { createLogger } from "../logger";

const log = createLogger("retry");

/** Thrown when the last attempt returned a value but `shouldAccept` was false (exhausted all attempts). */
export class RetryPredicateRejectedError extends Error {
  constructor(
    message: string,
    public readonly lastResult: unknown,
    public readonly totalAttempts: number,
  ) {
    super(message);
    this.name = "RetryPredicateRejectedError";
  }
}

export interface RetryOptions {
  /** Maximum number of attempts (including the initial call). */
  maxAttempts?: number;
  /** Base delay in ms between retries. Doubled on each subsequent retry. */
  baseDelayMs?: number;
  /**
   * Called after each attempt. Return `true` to accept the result and stop
   * retrying, `false` to retry (if attempts remain). Throwing inside the
   * predicate counts as a rejection and triggers a retry.
   *
   * When omitted, any non-throwing call is accepted.
   */
  shouldAccept?: (result: unknown, attempt: number) => boolean;
  /** Label shown in log messages (e.g. "createOrder"). */
  label?: string;
}

/**
 * Generic retry wrapper with exponential back-off.
 *
 * Retries when `fn` throws **or** when the optional `shouldAccept` predicate
 * returns `false`.
 */
export async function retry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: RetryOptions = {},
): Promise<T> {
  const {
    maxAttempts = 3,
    baseDelayMs = 500,
    shouldAccept,
    label = "retry",
  } = opts;

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await fn(attempt);

      if (shouldAccept && !shouldAccept(result as unknown, attempt)) {
        log.warn(`${label}: attempt ${attempt}/${maxAttempts} rejected by predicate`);
        if (attempt >= maxAttempts) {
          throw new RetryPredicateRejectedError(
            `${label}: result rejected after ${maxAttempts} attempts`,
            result,
            maxAttempts,
          );
        }
        lastError = new RetryPredicateRejectedError(
          `${label}: result rejected on attempt ${attempt}`,
          result,
          attempt,
        );
        const delay = baseDelayMs * Math.pow(2, attempt - 1);
        await sleep(delay);
        continue;
      }

      if (attempt > 1) {
        log.info(`${label}: succeeded on attempt ${attempt}`);
      }
      return result;
    } catch (err) {
      if (err instanceof RetryPredicateRejectedError) throw err;
      lastError = err;
      log.warn(`${label}: attempt ${attempt}/${maxAttempts} threw`, {
        error: err instanceof Error ? err.message : String(err),
      });
      if (attempt < maxAttempts) {
        const delay = baseDelayMs * Math.pow(2, attempt - 1);
        await sleep(delay);
      }
    }
  }

  throw lastError;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

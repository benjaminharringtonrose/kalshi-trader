/**
 * Vitest runs this before test files load so `config` builds with predictable env.
 */
process.env.KALSHI_API_KEY = process.env.KALSHI_API_KEY ?? "vitest-kalshi-key";

process.env.MIN_VOLUME = process.env.MIN_VOLUME ?? "0";
process.env.MIN_MINUTES_AFTER_OPEN = process.env.MIN_MINUTES_AFTER_OPEN ?? "0";
process.env.MIN_MINUTES_BEFORE_CLOSE = process.env.MIN_MINUTES_BEFORE_CLOSE ?? "0";
process.env.SHORT_TERM_MIN_CLOSE_MINUTES =
  process.env.SHORT_TERM_MIN_CLOSE_MINUTES ?? "0";
process.env.MAX_MINUTES_TO_CLOSE = process.env.MAX_MINUTES_TO_CLOSE ?? "1000";

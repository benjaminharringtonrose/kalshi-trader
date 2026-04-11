/**
 * Vitest runs this before test files load so `config` builds with predictable env.
 */
process.env.KALSHI_API_KEY = process.env.KALSHI_API_KEY ?? "vitest-kalshi-key";

/** Arb evaluator tests: permissive thresholds (see `evaluator.test.ts`). */
process.env.MIN_EDGE_PCT = process.env.MIN_EDGE_PCT ?? "-100";
process.env.MIN_VOLUME = process.env.MIN_VOLUME ?? "0";
process.env.MIN_MINUTES_AFTER_OPEN = process.env.MIN_MINUTES_AFTER_OPEN ?? "0";
process.env.MIN_MINUTES_BEFORE_CLOSE = process.env.MIN_MINUTES_BEFORE_CLOSE ?? "1";
process.env.MAX_MINUTES_TO_CLOSE = process.env.MAX_MINUTES_TO_CLOSE ?? "1000";
process.env.MIN_LEG_IMPLIED_ASK = process.env.MIN_LEG_IMPLIED_ASK ?? "0.01";

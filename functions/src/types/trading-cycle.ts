/**
 * Options for {@link runTradingCycle} (`functions/src/bot/trading-engine.ts`).
 */
export interface RunTradingCycleOptions {
  /** Scan/evaluate and refresh dashboard signals; skip bot orders (entries/exits), settlements, and loss-streak pause. Kalshi app trade sync still runs when enabled. */
  dryRun?: boolean;
  /**
   * When false, skip Kalshi app fills import for this cycle (scheduler uses this so sync runs
   * at most once per scheduled invocation among multiple iterations). Omitted = run when config allows.
   */
  runKalshiAppTradeSync?: boolean;
}

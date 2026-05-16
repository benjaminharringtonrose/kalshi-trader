/**
 * Scanner close-time window (not exposed in the dashboard); pinned on global save.
 */
export const FIFTEEN_MINUTE_SCANNER_DEFAULTS = {
  shortTermMaxCloseHours: 2,
  /** 0 = scan markets until Kalshi drops them (no “minutes until close” floor). */
  shortTermMinCloseMinutes: 0,
} as const;

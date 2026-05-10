/** Defaults aligned with app `FIFTEEN_MINUTE_SCANNER_DEFAULTS`. */
export const FIFTEEN_MINUTE_SCANNER_DEFAULTS = {
  shortTermMaxCloseHours: 2,
  /** 0 = do not exclude markets just because close is soon (still bounded by max horizon). */
  shortTermMinCloseMinutes: 0,
} as const;

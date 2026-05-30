/**
 * Stable 1-based indices for `[BUY-DEFERRAL-REASON]` logs (ev-directional).
 * When adding a new deferral path, assign the next integer and bump TOTAL.
 */
export const BuyDeferralCode = {
  MissingBestBids: 1,
  PositionOpenTopUpDisabled: 2,
  TopUpMaxCountReached: 3,
  TopUpTooSoon: 4,
  TopUpOutsideCloseWindow: 5,
  TopUpCooldownActive: 6,
  TopUpSideMismatch: 7,
  MarketNotEligibleTradingWindow: 8,
  InvalidMinutesToClose: 9,
  TooCloseToMarketClose: 10,
  TooFarFromMarketClose: 11,
  EntryHourDisabledEt: 12,
  DirectionalSpreadTooWideBothLegs: 13,
  CombinedSpreadTooWide: 14,
  // 15 reserved — PolymarketDisagreementTooHigh (removed)
  // 16 reserved — AtrSkipGate (removed)
  /** Opening / favorite path — message still includes `${reason}: …` prefix. */
  OpeningDominanceTooLow: 17,
  OpeningMinStrikeDistanceNotMet: 18,
  OpeningTopUpSpotVsStrikeGate: 19,
  OpeningLossCooldown: 20,
  OpeningRsiExhaustionYes: 21,
  OpeningRsiExhaustionNo: 22,
  OpeningVolumeTrendBelowMinimum: 23,
  // 24 reserved — OpeningPolymarketConfirmFailedYes (removed)
  // 25 reserved — OpeningPolymarketConfirmFailedNo (removed)
  OpeningEdgeTooLow: 26,
  OpeningHighEdgeEarlyDefer: 27,
  OpeningBuildDirectionalSignalFailed: 28,
  InsufficientTrendHistory: 29,
  DisplacementTooLow: 30,
  TrendStrengthBelowThreshold: 31,
  DirectionVsDisplacementMismatch: 32,
  MinStrikeDistanceNotMet: 33,
  TopUpSpotVsStrikeGate: 34,
  LossCooldownAfterPriorLoss: 35,
  SpotMomentumConfirmationFailed: 36,
  RsiExhaustionYes: 37,
  RsiExhaustionNo: 38,
  VolumeTrendBelowMinimum: 39,
  EmaCrossConfirmationFailed: 40,
  // 41 reserved — PolymarketConfirmFailedYes (removed)
  // 42 reserved — PolymarketConfirmFailedNo (removed)
  InvalidImpliedAskNonPositive: 43,
  CheapEntryTrendStrengthTooWeak: 44,
  EdgeTooLow: 45,
  HighEdgeEarlyMarketDefer: 46,
  BuildDirectionalSignalFailed: 47,
  /** Dual-leg mode: neither YES nor NO passed all per-leg gates. */
  DualLegNoEligibleSide: 48,
} as const;

export type BuyDeferralCode =
  (typeof BuyDeferralCode)[keyof typeof BuyDeferralCode];

const vals = Object.values(BuyDeferralCode) as number[];
export const BUY_DEFERRAL_CODE_COUNT = Math.max(...vals);

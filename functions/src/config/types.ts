export interface KalshiConfig {
  apiKey: string;
  privateKeyPem: string | undefined;
  baseUrl: string;
}

export interface RiskConfig {
  maxPositionSize: number;
  maxOpenPositions: number;
  dailyLossLimit: number;
  totalCapitalLimit: number;
  lossStreakPauseEnabled: boolean;
  lossStreakMinLosses: number;
  lossStreakWindowMinutes: number;
  lossStreakMaxLossAmount: number;
  lossStreakAutoResumeAfterHours: number;
}

export interface SignalConfig {
  minVolume: number;
  minVolume15m: number | undefined;
  shortTermMaxCloseHours: number;
  shortTermMinCloseMinutes: number;
  minMinutesAfterOpen: number;
  coinFlipMaxMidDeviation: number;
  minMinutesBeforeClose: number;
  maxMinutesToClose: number;
  disabledEntryHoursEt: number[];
  entryHoursStrictModeEnabled: boolean;
  entryHoursStrictMinStrikeDistancePct: number;
  /** Skip entries when edge × cost is below this ($); 0 = off. */
  minEstimatedPnlDollars: number;
}

export interface ExitConfig {
  minProfitPct: number;
  takeProfitDecliningSnapshots: number;
  trailingGivebackProfitPctPoints: number;
  trailingMinPeakProfitPct: number;
  closeDeadlineMinutes: number;
  enabled: boolean;
  stopLossPct: number;
  stopLossSpotProximityPct: number;
  reversalExitEnabled: boolean;
  reversalMinSnapshots: number;
  reversalTrendStrength: number;
  reversalMinHoldMs: number;
  reversalMinDisplacement: number;
  reversalMinPriceMove: number;
  hedgeEnabled: boolean;
  hedgeMaxMinutesToClose: number;
  hedgeSizeMultiplier: number;
  earlyTakeProfitEnabled: boolean;
  earlyTakeProfitPrice: number;
  earlyTakeProfitMinMinutesLeft: number;
  earlyTakeProfitMaxSpotDistancePct: number;
  earlyCutLossEnabled: boolean;
  earlyCutLossPrice: number;
  earlyCutLossMinMinutesLeft: number;
}

export interface MomentumConfig {
  minSnapshots: number;
  minTrendStrength: number;
  minPriceMove: number;
  minEdgePct: number;
  maxEntryImpliedAsk: number;
  minEntryImpliedAsk: number;
  cheapEntryMaxImpliedAsk: number;
  cheapEntryMinEdgeMultiplier: number;
  cheapEntryMinTrendStrengthMultiplier: number;
  minCounterpartyDepth: number;
  openingSnipeEnabled: boolean;
  openingMinDominance: number;
  useLooseListingFilter: boolean;
  minListingVolume: number;
  maxSpread: number;
  maxDirectionalSpread: number;
  depthWeight: number;
  minDisplacement: number;
  probBoostPerStrength: number;
  minPositionSize: number;
  positionSizingMode: "edge" | "trend_spread";
  positionSizingTrendWeight: number;
  positionSizingSpreadRef: number;
  lossCooldownMs: number;
  minStrikeDistancePct: number;
  spotDistanceWeight: number;
  spotMomentumWeight: number;
  spotConfirmationRequired: boolean;
  rsiExhaustionGateEnabled: boolean;
  rsiExhaustionMaxEntry: number;
  rsiExhaustionMaxEntry15mYes: number;
  volumeMinTrendForEntry: number;
  emaCrossConfirmEnabled: boolean;
  topUpEnabled: boolean;
  topUpCooldownMs: number;
  topUpMinCyclesSinceOpen: number;
  topUpMinMsSinceFirstOpen: number;
  topUpMaxCount: number;
  topUpEdgeMultiplier: number;
  topUpTrendMultiplier: number;
  topUpMaxMinutesToClose: number;
  topUpMinSpotVsStrikePct: number;
  highEdgeDeferMinEdgePct: number;
  highEdgeDeferMaxMarketAgeMinutes: number;
  highEdgeDeferMinSpread: number;
  highEdgeDeferThinHistoryExtraSnapshots: number;
  highEdgeDeferEnabled: boolean;
  dualLegEdgeSelectionEnabled: boolean;
}

export interface CoinbaseConfig {
  enabled: boolean;
  apiKey: string;
  apiSecret: string;
}

export interface SpotMovePushConfig {
  enabled: boolean;
  defaultMinMovePct: number;
  minMovePctByPrefix: Record<string, number>;
  windowMinutes: number;
  cooldownMinutes: number;
  watchPrefixes: string[];
}

export interface OrderbookConfig {
  minIntervalMs: number;
  maxRetries: number;
  retryBaseMs: number;
}

export interface MarketsConfig {
  cryptoOnly: boolean;
  cryptoExcludeEventPrefixes: string[];
  cryptoEventPrefixes: string[];
  cryptoUseSeriesMarketFetch: boolean;
  cryptoSeriesTickers: string[];
  cryptoIntradayOnly: boolean;
  crypto15mOnly: boolean;
  cryptoExcludeTickerPrefixes: string[];
}

export interface AiModelConfig {
  enabled: boolean;
  sequenceLength: number;
  validationSplit: number;
  epochs: number;
  batchSize: number;
  learningRate: number;
  gruUnits: number;
  denseUnits: number;
  dropoutRate: number;
  autoClassWeight: boolean;
  lossClassWeightMultiplier: number;
  focalLossGamma: number;
  focalLossAlpha: number;
  lossObjectiveFpWeight: number;
  objectiveCheckpointEveryNEpochs: number;
  useLayerNorm: boolean;
  denseUnits2: number;
  twoHeadEnabled: boolean;
  balancedMinibatches: boolean;
  labelDeadzonePnl: number;
  labelMode: "settlement_pnl" | "block_entry";
  calibrationEnabled: boolean;
  minSettledTrades: number;
  scheduledTrainingEnabled: boolean;
  scheduleCron: string;
  blockPredictedLosses: boolean;
  trainPredWinOnly: boolean;
  confidenceThreshold: number;
  aiDecisionMultiplier: number;
  aiLossDecisionMultiplier: number;
  shadowGateLoggingEnabled: boolean;
  promotionHoldoutCheckpointEnabled: boolean;
  promotionHoldoutThreshold: number;
  promotionHoldoutMaxFp: number;
  trainingSyntheticJsonl: string;
  spotEntryCycleBackfill: boolean;
  spotEntryCycleBackfillMaxFetches: number;
}

export interface Config {
  kalshi: KalshiConfig;
  risk: RiskConfig;
  signal: SignalConfig;
  paperTrade: boolean;
  paperInitialBalance: number;
  exit: ExitConfig;
  momentum: MomentumConfig;
  coinbase: CoinbaseConfig;
  spotMovePush: SpotMovePushConfig;
  scanIntervalMs: number;
  orderbook: OrderbookConfig;
  markets: MarketsConfig;
  syncKalshiAppTrades: boolean;
  syncKalshiAppTradesLookbackHours: number;
  syncKalshiAppTradesMinIntervalMs: number;
  aiModel: AiModelConfig;
}

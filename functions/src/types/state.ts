export interface PersistedState {
  paused: boolean;
  /**
   * When true, `paused` was set automatically because of hard-blocked entry hours
   * (cleared when the clock leaves that window or on manual pause/resume).
   */
  pausedByEntryHours?: boolean;
  /** Sum of settled `pnl` for the current US/Eastern calendar day (`settledAt`). */
  dailyNetRealizedPnl: number;
  /** `YYYY-MM-DD` in `America/New_York` for the last daily risk reset. */
  lastResetDate: string;
  paperBalance: number | null;
  enabledStrategies?: string[];
  scanCount: number;
  lastScanAt: string | null;
  startedAt: string;
  paperTradeOverride?: boolean;
  /**
   * Manual resume guard for loss-streak auto-pause.
   * When set, only losses settled strictly after this time are eligible
   * to trigger a new loss-streak auto-pause.
   */
  lossStreakResumeAfterMs?: number;
  /**
   * Set when `maybePauseForLossStreak` pauses the bot; cleared on resume (manual or auto).
   * Used with `lossStreakAutoResumeAfterHours` to auto-resume after a delay.
   */
  lossStreakPausedAtMs?: number | null;
  /**
   * While entry hours are hard-blocked, we run exits/settlements at most once per Eastern
   * wall-clock hour; this stores the last ET hour (0–23) where that heavy idle pass ran.
   * Cleared when not in a blocked hour.
   */
  entryHoursHeavyIdleLastEtHour?: number | null;
  /** Last time `syncKalshiAppTradesFromApi` ran from the engine (ms); used to throttle reads. */
  lastKalshiAppSyncAtMs?: number;
  /** Per-asset cooldown for big Coinbase spot-move push alerts (Kalshi prefix keys). */
  spotMovePushLastByPrefix?: Record<
    string,
    { lastPushAtMs: number; lastMovePct: number }
  >;
}

export interface RiskStatus {
  dailyNetRealizedPnl: number;
  dailyLossUsed: number;
  dailyLossLimit: number;
  openPositions: number;
  maxOpenPositions: number;
  capitalDeployed: number;
  totalCapitalLimit: number;
  paperBalance: number | null;
  kalshiBalance: number | null;
}

import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { runTradingCycle, reconcileSettlementPnl } from "./trading-engine";
import {
  loadState,
  saveState,
  saveRisk,
  mergeBotConfig,
  saveSignalsAndScanned,
  deleteAllTrades,
  deleteAllPositions,
  deleteAllAlerts,
  deleteAllActivityLogs,
  deleteAllBuyDeferrals,
  clearPeakRoiFromAllPriceHistory,
  prunePriceHistoryToEasternToday,
  pruneBuyDeferralsToEasternToday,
  saveConfigOverrides,
  saveConfigOverridesForMarket,
  addAlert,
  type MarketScope,
  type RiskOverrides,
} from "./firestore-persistence";
import { v4 as uuidv4 } from "uuid";
import { createLogger } from "./logger";
import { config, applyPaperTradeOverride, applyRiskOverrides } from "./config";

const log = createLogger("index");

const iterationsPerRun = 5;
const ET_HOUR_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  hourCycle: "h23",
});

function currentEtHour(nowMs: number): number | null {
  const parts = ET_HOUR_FMT.formatToParts(new Date(nowMs));
  const raw = parts.find((p) => p.type === "hour")?.value;
  const h = raw !== undefined ? Number(raw) : NaN;
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : null;
}

function isEntryHourBlockedNow(nowMs: number): {
  blocked: boolean;
  hourEt: number | null;
} {
  const hourEt = currentEtHour(nowMs);
  const toggledHour =
    hourEt !== null && config.signal.disabledEntryHoursEt.includes(hourEt);
  const strictHoursActive =
    toggledHour && config.signal.entryHoursStrictModeEnabled;
  return { blocked: toggledHour && !strictHoursActive, hourEt };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const tradingEngine = onSchedule(
  {
    schedule: "every 1 minutes",
    timeoutSeconds: 120,
    memory: "512MiB",
  },
  async () => {
    log.info("Trading engine scheduled function started");

    for (let i = 0; i < iterationsPerRun; i++) {
      const start = Date.now();
      try {
        await runTradingCycle();
      } catch (err) {
        log.error("Trading cycle error", {
          iteration: i,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      if (i < iterationsPerRun - 1) {
        const elapsed = Date.now() - start;
        const remaining = Math.max(0, config.scanIntervalMs - elapsed);
        if (remaining > 0) await sleep(remaining);
      }
    }

    log.info("Trading engine scheduled function completed");
  },
);

/** Once per day at 1:35 PM Eastern: trim `priceHistory` to today (America/New_York); deletes docs with no remaining snapshots. */
export const prunePriceHistoryDaily = onSchedule(
  {
    schedule: "35 13 * * *",
    timeZone: "America/New_York",
    timeoutSeconds: 300,
    memory: "256MiB",
  },
  async () => {
    log.info("Price history prune started");
    try {
      const result = await prunePriceHistoryToEasternToday();
      log.info("Price history prune complete", result);
    } catch (err) {
      log.error("Price history prune failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  },
);

/** Once per day at 1:40 PM Eastern: delete `buyDeferrals` that are not from today (America/New_York). */
export const pruneBuyDeferralsDaily = onSchedule(
  {
    schedule: "40 13 * * *",
    timeZone: "America/New_York",
    timeoutSeconds: 300,
    memory: "256MiB",
  },
  async () => {
    log.info("Buy deferrals prune started");
    try {
      const result = await pruneBuyDeferralsToEasternToday();
      log.info("Buy deferrals prune complete", result);
    } catch (err) {
      log.error("Buy deferrals prune failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  },
);

export const commandHandler = onCall(
  {
    memory: "256MiB",
    region: "us-central1",
    cors: true,
    /** Required for web/Expo: Cloud Run must allow unauthenticated invoke; SDK sends no user IAM token. */
    invoker: "public",
  },
  async (request) => {
    const { command, strategyId } = request.data as {
      command: string;
      strategyId?: string;
    };

    log.info("Command received", { command, strategyId });

    const state = await loadState();

    switch (command) {
      case "pause":
        state.paused = true;
        await saveState(state);
        return { success: true, message: "Bot paused" };

      case "resume":
        {
          const nowMs = Date.now();
          const { blocked, hourEt } = isEntryHourBlockedNow(nowMs);
          if (blocked) {
            throw new HttpsError(
              "failed-precondition",
              `Cannot resume during restricted ET hour (${hourEt}). Wait until an allowed hour or enable strict entry-hours mode.`,
            );
          }
        }
        state.paused = false;
        // Respect manual resume: ignore losses already settled up to this moment.
        state.lossStreakResumeAfterMs = Date.now();
        await saveState(state);
        return { success: true, message: "Bot resumed" };

      case "reset_paper":
        state.paperBalance = config.paperInitialBalance;
        state.dailyNetRealizedPnl = 0;
        state.paused = false;
        state.scanCount = 0;
        state.lastScanAt = null;
        state.lastResetDate = new Date().toISOString().slice(0, 10);
        state.lossStreakResumeAfterMs = 0;
        await saveState(state);
        await deleteAllTrades();
        await deleteAllPositions();
        await deleteAllAlerts();
        await deleteAllActivityLogs();
        await deleteAllBuyDeferrals();
        await clearPeakRoiFromAllPriceHistory();
        await saveRisk({
          dailyNetRealizedPnl: 0,
          dailyLossUsed: 0,
          dailyLossLimit: config.risk.dailyLossLimit,
          openPositions: 0,
          maxOpenPositions: config.risk.maxOpenPositions,
          capitalDeployed: 0,
          totalCapitalLimit: config.risk.totalCapitalLimit,
          paperBalance: state.paperBalance,
          kalshiBalance: null,
        });
        await saveSignalsAndScanned([], []);
        return { success: true, message: "Paper state reset" };

      case "toggle_strategy":
        if (!strategyId) {
          throw new HttpsError("invalid-argument", "strategyId is required");
        }
        const sid = strategyId === "momentum" ? "custom" : strategyId;
        const strategies = state.enabledStrategies ?? ["custom"];
        const idx = strategies.indexOf(sid);
        if (idx >= 0) {
          strategies.splice(idx, 1);
        } else {
          strategies.push(sid);
        }
        state.enabledStrategies = strategies;
        await saveState(state);
        return {
          success: true,
          message: `Strategy ${sid} ${idx >= 0 ? "disabled" : "enabled"}`,
        };

      case "toggle_paper": {
        const nowPaper = state.paperTradeOverride ?? config.paperTrade;
        state.paperTradeOverride = !nowPaper;
        applyPaperTradeOverride(state.paperTradeOverride);
        if (state.paperTradeOverride) {
          state.paperBalance = state.paperBalance ?? config.paperInitialBalance;
        }
        await saveState(state);
        await mergeBotConfig({ paperTrade: config.paperTrade });
        const mode = state.paperTradeOverride ? "PAPER" : "LIVE";
        return { success: true, message: `Switched to ${mode} trading` };
      }

      case "update_config": {
        const { overrides, marketScope } = request.data as {
          command: string;
          overrides?: RiskOverrides;
          marketScope?: "global" | MarketScope;
        };
        if (!overrides)
          throw new HttpsError("invalid-argument", "overrides required");
        const scope = marketScope ?? "global";
        if (scope === "global") {
          await saveConfigOverrides(overrides);
          applyRiskOverrides(overrides);
        } else {
          // Global-only knobs should never be persisted under per-market scope.
          const {
            maxOpenPositions: _ignoredMaxOpenPositions,
            minCloseHours: _ignoredMinCloseHours,
            shortTermMaxCloseHours: _ignoredShortTermMaxCloseHours,
            shortTermMinCloseMinutes: _ignoredShortTermMinCloseMinutes,
            minMinutesAfterOpen: _ignoredMinMinutesAfterOpen,
            minMinutesBeforeClose: _ignoredMinMinutesBeforeClose,
            maxMinutesToClose: _ignoredMaxMinutesToClose,
            disabledEntryHoursEt: _ignoredDisabledEntryHoursEt,
            entryHoursStrictModeEnabled: _ignoredEntryHoursStrictModeEnabled,
            entryHoursStrictMinStrikeDistancePct:
              _ignoredEntryHoursStrictMinStrikeDistancePct,
            totalCapitalLimit: _ignoredTotalCapitalLimit,
            lossStreakPauseEnabled: _ignoredLossStreakPauseEnabled,
            lossStreakMinLosses: _ignoredLossStreakMinLosses,
            lossStreakWindowMinutes: _ignoredLossStreakWindowMinutes,
            lossStreakMaxLossAmount: _ignoredLossStreakMaxLossAmount,
            cryptoEventPrefixes: _ignoredCryptoEventPrefixes,
            ...marketOverrides
          } = overrides;
          await saveConfigOverridesForMarket(scope, marketOverrides);
        }
        const changedKeys = Object.keys(overrides);
        await addAlert({
          id: uuidv4(),
          severity: "info",
          message:
            changedKeys.length > 0
              ? `Config updated via dashboard [${scope}]: ${changedKeys.join(", ")}`
              : `Config updated via dashboard [${scope}]`,
          timestamp: new Date().toISOString(),
        });
        return { success: true, message: "Config overrides saved" };
      }

      case "reconcile_pnl": {
        const result = await reconcileSettlementPnl();
        return {
          success: true,
          message: `Reconciled ${result.updated}/${result.checked} trades (${result.skipped} skipped)`,
          ...result,
        };
      }

      default:
        throw new HttpsError("invalid-argument", `Unknown command: ${command}`);
    }
  },
);

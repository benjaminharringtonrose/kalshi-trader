import { onSchedule } from "firebase-functions/v2/scheduler";
import {
  onDocumentCreated,
  onDocumentUpdated,
} from "firebase-functions/v2/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  runTradingCycle,
  reconcileSettlementPnl,
  refreshLiveKalshiBalanceInRiskStatus,
} from "./bot/trading-engine";
import {
  KALSHI_APP_MANUAL_SYNC_LOOKBACK_HOURS,
  syncKalshiAppTradesFromApi,
} from "./services/kalshi-external-trade-sync";
import {
  loadState,
  saveState,
  saveRisk,
  mergeBotRisk,
  mergeBotConfig,
  saveSignalsAndScanned,
  markAllTradesArchived,
  deleteAllPositions,
  deleteAllAlerts,
  clearPeakRoiFromAllPriceHistory,
  prunePriceHistoryToEasternToday,
  saveConfigOverrides,
  saveConfigOverridesForMarket,
  removeGlobalConfigOverridesEntryGuardFields,
  removePerMarketRsiExhaustionMaxEntry15mYes,
  addAlert,
  clearAllTradeAiInferenceFields,
  type MarketScope,
  type RiskOverrides,
} from "./services/firestore-service";
import { v4 as uuidv4 } from "uuid";
import { createLogger } from "./utils/logger";
import {
  config,
  applyPaperTradeOverride,
  applyRiskOverrides,
  buildAiModelConfigFromEnv,
  resetMomentumEntryGuardsToEnvDefaults,
  resetMomentumPositionSizingToEnvDefaults,
} from "./config";
import { stripEntryGuardKeysFromGlobalOverrides } from "./types/risk-overrides";
import { isEntryHourBlockedNow } from "./bot/policy/entry-hours";
import { trainAndPersistGruModel } from "./gru/training/trainer";
import { etDayPrefix } from "./utils/pnl";
import type { Signal, TradeRecord } from "./types";
import { previewAiAtCurrentStrike } from "./gru/models/strike-preview";
import {
  shouldSendTradeTakenPush,
  sendTradeTakenPush,
  shouldSendTradeSettledPush,
  sendTradeSettledPush,
  isNewSettlementTransition,
} from "./services/push-notifications";

const log = createLogger("index");

const iterationsPerRun = 5;
const aiModelConfig = buildAiModelConfigFromEnv();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const tradingEngine = onSchedule(
  {
    schedule: "every 1 minutes",
    timeoutSeconds: 120,
    memory: "512MiB",
    maxInstances: 2,
  },
  async () => {
    log.info("Trading engine scheduled function started");

    for (let i = 0; i < iterationsPerRun; i++) {
      const start = Date.now();
      try {
        await runTradingCycle({
          runKalshiAppTradeSync: i === 0,
        });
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

/** Twice-daily AI model retraining (ET) for offline prediction analysis. */
// export const trainGruModel = onSchedule(
//   {
//     schedule: aiModelConfig.scheduleCron,
//     timeZone: "America/New_York",
//     timeoutSeconds: 1200,
//     memory: "1GiB",
//     maxInstances: 1,
//   },
//   async () => {
//     if (!aiModelConfig.scheduledTrainingEnabled) {
//       log.info("AI model training schedule disabled; skipping");
//       return;
//     }
//     const result = await trainAndPersistGruModel({ source: "scheduled" });
//     if (result.status === "failed") {
//       throw new Error(result.reason ?? "Unknown GRU training failure");
//     }
//     log.info("AI model training finished", {
//       status: result.status,
//       reason: result.reason,
//       modelVersion: result.run?.modelVersion,
//       valAccuracy: result.run?.valAccuracy,
//       valAuc: result.run?.valAuc,
//     });
//   },
// );

export const commandHandler = onCall(
  {
    memory: "1GiB",
    timeoutSeconds: 240,
    region: "us-central1",
    cors: true,
    /** Required for web/Expo: Cloud Run must allow unauthenticated invoke; SDK sends no user IAM token. */
    invoker: "public",
  },
  async (request) => {
    log.info("commandHandler invoked", {
      hasData: request.data != null,
      authUid: request.auth?.uid ?? null,
    });

    const { command, strategyId } = request.data as {
      command: string;
      strategyId?: string;
    };

    log.info("Command received", { command, strategyId });

    try {
      const state = await loadState();

      switch (command) {
        case "pause":
          state.paused = true;
          state.pausedByEntryHours = false;
          state.lossStreakPausedAtMs = null;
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
          state.pausedByEntryHours = false;
          state.lossStreakPausedAtMs = null;
          // Respect manual resume: ignore losses already settled up to this moment.
          state.lossStreakResumeAfterMs = Date.now();
          await saveState(state);
          return { success: true, message: "Bot resumed" };

        case "reset_paper":
          state.paperBalance = config.paperInitialBalance;
          state.dailyNetRealizedPnl = 0;
          state.paused = false;
          state.pausedByEntryHours = false;
          state.scanCount = 0;
          state.lastScanAt = null;
          state.lastResetDate = etDayPrefix();
          state.lossStreakResumeAfterMs = 0;
          state.lossStreakPausedAtMs = null;
          await saveState(state);
          const archivedTradeCount = await markAllTradesArchived();
          await deleteAllPositions();
          await deleteAllAlerts();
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
          return {
            success: true,
            message:
              archivedTradeCount > 0
                ? `Paper state reset (${archivedTradeCount} trade${archivedTradeCount === 1 ? "" : "s"} archived for training)`
                : "Paper state reset",
          };

        case "fund_paper": {
          const amount = (request.data as { amount?: number }).amount;
          if (
            typeof amount !== "number" ||
            !Number.isFinite(amount) ||
            amount <= 0
          ) {
            throw new HttpsError(
              "invalid-argument",
              "amount must be a positive number",
            );
          }
          const base = state.paperBalance ?? config.paperInitialBalance;
          state.paperBalance = base + amount;
          await saveState(state);
          await mergeBotRisk({ paperBalance: state.paperBalance });
          return {
            success: true,
            message: `Added $${amount.toFixed(2)} — paper balance $${state.paperBalance.toFixed(2)}`,
          };
        }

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
            state.paperBalance =
              state.paperBalance ?? config.paperInitialBalance;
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
          const globalSanitized =
            scope === "global"
              ? stripEntryGuardKeysFromGlobalOverrides(overrides)
              : null;
          if (scope === "global") {
            await saveConfigOverrides(globalSanitized!);
            await removeGlobalConfigOverridesEntryGuardFields();
            await removePerMarketRsiExhaustionMaxEntry15mYes();
            applyRiskOverrides(globalSanitized!);
            resetMomentumEntryGuardsToEnvDefaults();
            resetMomentumPositionSizingToEnvDefaults();
          } else {
            // Global-only knobs should never be persisted under per-market scope.
            const {
              maxPositionSize: _ignoredMaxPositionSize,
              dailyLossLimit: _ignoredDailyLossLimit,
              maxOpenPositions: _ignoredMaxOpenPositions,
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
              lossStreakAutoResumeAfterHours:
                _ignoredLossStreakAutoResumeAfterHours,
              cryptoEventPrefixes: _ignoredCryptoEventPrefixes,
              highEdgeDeferEnabled: _ignoredHighEdgeDeferEnabled,
              rsiExhaustionGateEnabled: _ignoredRsiExhaustionGateEnabled,
              rsiExhaustionMaxEntry15mYes: _ignoredRsiExhaustionMaxEntry15mYes,
              highEdgeDeferMinEdgePct: _ignoredHighEdgeDeferMinEdgePct,
              highEdgeDeferMaxMarketAgeMinutes:
                _ignoredHighEdgeDeferMaxMarketAgeMinutes,
              highEdgeDeferMinSpread: _ignoredHighEdgeDeferMinSpread,
              highEdgeDeferThinHistoryExtraSnapshots:
                _ignoredHighEdgeDeferThinHistoryExtraSnapshots,
              exitMonitorEnabled: _ignoredExitMonitorEnabled,
              stopLossPct: _ignoredStopLossPct,
              stopLossSpotProximityPct: _ignoredStopLossSpotProximityPct,
              earlyTakeProfitEnabled: _ignoredEarlyTakeProfitEnabled,
              earlyTakeProfitPrice: _ignoredEarlyTakeProfitPrice,
              earlyTakeProfitMinMinutesLeft:
                _ignoredEarlyTakeProfitMinMinutesLeft,
              earlyTakeProfitMaxSpotDistancePct:
                _ignoredEarlyTakeProfitMaxSpotDistancePct,
              earlyCutLossEnabled: _ignoredEarlyCutLossEnabled,
              earlyCutLossPrice: _ignoredEarlyCutLossPrice,
              earlyCutLossMinMinutesLeft: _ignoredEarlyCutLossMinMinutesLeft,
              aiModelBlockPredictedLosses: _ignoredAiModelBlockPredictedLosses,
              aiModelConfidenceThreshold: _ignoredAiModelConfidenceThreshold,
              aiDecisionMultiplier: _ignoredAiDecisionMultiplier,
              aiLossDecisionMultiplier: _ignoredAiLossDecisionMultiplier,
              minEstimatedPnlDollars: _ignoredMinEstimatedPnlDollars,
              spotMovePushEnabled: _ignoredSpotMovePushEnabled,
              spotMovePushMinMovePctByPrefix:
                _ignoredSpotMovePushMinMovePctByPrefix,
              spotMovePushWatchPrefixes: _ignoredSpotMovePushWatchPrefixes,
              ...marketOverrides
            } = overrides;
            await saveConfigOverridesForMarket(scope, marketOverrides);
          }
          const changedKeys = Object.keys(
            scope === "global" ? globalSanitized! : overrides,
          );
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

        case "sync_kalshi_app_trades": {
          const result = await syncKalshiAppTradesFromApi({
            ignoreConfig: true,
            lookbackHours: KALSHI_APP_MANUAL_SYNC_LOOKBACK_HOURS,
          });
          await refreshLiveKalshiBalanceInRiskStatus();
          return {
            success: true,
            message: `Kalshi app sync: imported ${result.imported}, reconciled fills ${result.reconciledBuyFills}, market refresh ${result.reconciledFromMarkets}, settled ${result.settledFromSells}, partial ${result.partialFromSells}, skipped tracked ${result.skippedAlreadyTracked}, skipped duplicate ${result.skippedLikelyDuplicate}, skipped non-buy ${result.skippedNoBuyFills}, errors ${result.errors}`,
            ...result,
          };
        }

        case "refresh_trades_from_kalshi": {
          if (config.paperTrade) {
            return {
              success: true,
              message: "Kalshi refresh skipped (paper trading mode)",
            };
          }
          log.info("Kalshi refresh: starting sync + P&L reconcile");
          const result = await syncKalshiAppTradesFromApi({
            ignoreConfig: true,
            lookbackHours: KALSHI_APP_MANUAL_SYNC_LOOKBACK_HOURS,
            alsoReconcileSettlementPnl: true,
            skipMarketTitleReconcile: true,
          });
          log.info("Kalshi refresh: sync complete");
          await refreshLiveKalshiBalanceInRiskStatus();
          const sr = result.settlementReconcile;
          const syncPart = `Sync: imported ${result.imported}, fills ${result.reconciledBuyFills}, markets ${result.reconciledFromMarkets}, settled ${result.settledFromSells}, partial ${result.partialFromSells}, errors ${result.errors}`;
          const settlePart =
            sr != null
              ? ` | P&L reconcile: ${sr.updated}/${sr.checked} (${sr.skipped} skipped)`
              : "";
          return {
            success: true,
            message: `${syncPart}${settlePart}`,
            ...result,
          };
        }

        case "dry_run_cycle": {
          await runTradingCycle({ dryRun: true });
          return {
            success: true,
            message: "Dry run complete (no trades)",
          };
        }

        case "reset_trade_ai_fields": {
          const { tradeCount, batchCommits } =
            await clearAllTradeAiInferenceFields();
          await addAlert({
            id: uuidv4(),
            severity: "info",
            message: `Cleared AI fields on ${tradeCount} trade(s) (${batchCommits} batch commit(s))`,
            timestamp: new Date().toISOString(),
          });
          return {
            success: true,
            message: `Removed AI inference fields from ${tradeCount} trade(s).`,
            tradeCount,
            batchCommits,
          };
        }

        case "ai_preview_strike": {
          const { signal, strikePrice } = request.data as {
            command: string;
            signal?: Signal;
            strikePrice?: number;
          };
          if (!signal) {
            throw new HttpsError("invalid-argument", "signal is required");
          }
          return previewAiAtCurrentStrike({
            signal,
            strikeOverride: strikePrice,
          });
        }

        default:
          throw new HttpsError(
            "invalid-argument",
            `Unknown command: ${command}`,
          );
      }
    } catch (err) {
      log.error("Command failed", {
        command,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
      if (err instanceof HttpsError) throw err;
      throw new HttpsError(
        "internal",
        err instanceof Error ? err.message : "Command failed",
      );
    }
  },
);

export const onTradeCreatedPush = onDocumentCreated(
  {
    document: "trades/{tradeId}",
    region: "us-central1",
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const trade = snap.data() as TradeRecord;
    try {
      if (shouldSendTradeTakenPush(trade)) {
        await sendTradeTakenPush(trade);
      } else if (shouldSendTradeSettledPush(trade)) {
        await sendTradeSettledPush(trade);
      }
    } catch (err) {
      log.error("trade push failed", { tradeId: snap.id, err });
    }
  },
);

export const onTradeSettledPush = onDocumentUpdated(
  {
    document: "trades/{tradeId}",
    region: "us-central1",
  },
  async (event) => {
    const change = event.data;
    if (!change) return;
    const before = change.before.data() as TradeRecord;
    const after = change.after.data() as TradeRecord;
    if (!isNewSettlementTransition(before, after)) return;
    if (!shouldSendTradeSettledPush(after)) return;
    try {
      await sendTradeSettledPush(after);
    } catch (err) {
      log.error("trade settled push failed", { tradeId: change.after.id, err });
    }
  },
);

log.info("Functions index loaded", {
  commandHandler: "us-central1",
  timeoutSeconds: 240,
});

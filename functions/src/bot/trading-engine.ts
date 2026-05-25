/**
 * Trading engine dispatcher. Owns only the cross-cutting prep work — config
 * mirroring, loss-streak auto-resume, spot-price push, Kalshi app trade sync,
 * entry-hours schedule bookkeeping — and then hands off to a cycle-mode
 * handler under `./cycle`.
 *
 * Public surface:
 *  - `runTradingCycle(options?)` — driven by the scheduled Cloud Function and
 *    manual HTTPS endpoints.
 *  - `reconcileSettlementPnl()` — exposed for dashboard "Reconcile P&L" button.
 *  - `refreshLiveKalshiBalanceInRiskStatus()` — exposed for dashboard refresh.
 *
 * Nothing in `bot/cycle/*` should be re-exported from here; everything else is
 * an implementation detail.
 */
import { v4 as uuidv4 } from "uuid";
import {
  config,
  applyPaperTradeOverride,
  applyRiskOverrides,
  resetMomentumEntryGuardsToEnvDefaults,
  resetMomentumPositionSizingToEnvDefaults,
} from "../config";
import { getMarketLiveOrHistorical } from "../services/kalshi-market-lookup";
import { getPortfolioApi } from "../services/kalshi-client";
import { isEntryHourBlockedNow } from "./policy/entry-hours";
import { computeTradesLowerBoundIso } from "./cycle/trades-window";
import { RiskManager } from "./policy/risk";
import type {
  PersistedState,
  RunTradingCycleOptions,
} from "../types";
import {
  loadState,
  saveState,
  loadPositions,
  loadTrades,
  saveRisk,
  addAlerts,
  loadConfigOverrides,
  loadConfigOverridesByMarket,
} from "../persistence/firestore-persistence";
import { createLogger } from "../utils/logger";
import { syncKalshiAppTradesFromApi } from "../services/kalshi-external-trade-sync";
import { maybeNotifySpotPriceMoves } from "../services/spot-move-push";
import {
  finalizeSettlementReconcileState,
  reconcileSettlementPnlAgainstMarkets,
} from "../services/settlement-pnl-reconcile";
import { createCycleContext } from "./cycle/context";
import { selectCycleMode, type CycleMode } from "./cycle/mode-selector";
import { getCoinbaseService } from "./cycle/cycle-shared";
import { runFullCycle } from "./cycle/full-cycle";
import { runIdleHeavyCycle } from "./cycle/idle-heavy";
import {
  runIdleMinimalCycle,
  runManualPauseCycle,
} from "./cycle/idle-minimal";

export type { RunTradingCycleOptions };

const log = createLogger("trading-engine");

/**
 * Refetch Kalshi cash balance and persist `bot/risk` (dashboard gauges).
 * No-op in paper mode. Used after manual Kalshi app sync from the app.
 */
export async function refreshLiveKalshiBalanceInRiskStatus(): Promise<void> {
  if (config.paperTrade) return;
  const state = await loadState();
  const positions = await loadPositions();
  const riskManager = new RiskManager(state, positions);
  try {
    const bal = await getPortfolioApi().getBalance();
    riskManager.setKalshiBalance(bal.data.balance);
  } catch (err) {
    log.warn("Failed to fetch Kalshi balance (manual refresh)", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  await saveRisk(riskManager.getStatus());
}

export async function reconcileSettlementPnl(): Promise<{
  checked: number;
  updated: number;
  skipped: number;
  details: {
    tradeId: string;
    ticker: string;
    oldPnl: number;
    newPnl: number;
  }[];
}> {
  const trades = await loadTrades();
  const result = await reconcileSettlementPnlAgainstMarkets(
    trades,
    getMarketLiveOrHistorical,
  );
  await finalizeSettlementReconcileState();
  return result;
}

/** Clears loss-streak pause after configured delay (same entry-hour guard as manual resume). */
async function maybeAutoResumeFromLossStreak(
  state: PersistedState,
  dryRun: boolean,
): Promise<void> {
  if (dryRun) return;
  const hours = config.risk.lossStreakAutoResumeAfterHours;
  if (hours <= 0) return;
  if (!state.paused || state.pausedByEntryHours) return;
  const at = state.lossStreakPausedAtMs;
  if (at == null || at <= 0) return;
  if (Date.now() - at < hours * 3_600_000) return;
  const { blocked, hourEt } = isEntryHourBlockedNow(Date.now());
  if (blocked) {
    log.info("Loss-streak auto-resume skipped (restricted entry hour)", {
      hourEt,
    });
    return;
  }
  state.paused = false;
  state.pausedByEntryHours = false;
  state.lossStreakPausedAtMs = null;
  state.lossStreakResumeAfterMs = Date.now();
  await saveState(state);
  await addAlerts([
    {
      id: uuidv4(),
      severity: "info",
      message: `Loss-streak auto-resume: ${hours}h elapsed since loss-streak pause`,
      timestamp: new Date().toISOString(),
    },
  ]);
  log.info("Loss-streak auto-resume", { hours, pausedAtMs: at });
}

/**
 * Reconcile `state.paused` / `state.pausedByEntryHours` /
 * `state.entryHoursHeavyIdleLastEtHour` with the current ET hour.
 * Mutates state in-place and persists if anything changed.
 */
async function reconcileEntryHoursSchedule(
  state: PersistedState,
  nowMs: number,
): Promise<void> {
  const entrySchedule = isEntryHourBlockedNow(nowMs);
  let dirty = false;
  if (!entrySchedule.blocked) {
    if (state.entryHoursHeavyIdleLastEtHour != null) {
      state.entryHoursHeavyIdleLastEtHour = null;
      dirty = true;
    }
    if (state.pausedByEntryHours) {
      state.paused = false;
      state.pausedByEntryHours = false;
      dirty = true;
    }
  } else if (!state.paused) {
    state.paused = true;
    state.pausedByEntryHours = true;
    dirty = true;
    log.info("Auto-paused for restricted entry hours", {
      hourEt: entrySchedule.hourEt,
    });
  }
  if (dirty) {
    await saveState(state);
  }
}

async function maybeRunKalshiAppSync(
  state: PersistedState,
  options: RunTradingCycleOptions | undefined,
  nowMs: number,
): Promise<void> {
  const runKalshiSync =
    config.syncKalshiAppTrades &&
    !config.paperTrade &&
    options?.runKalshiAppTradeSync !== false;
  if (!runKalshiSync) return;
  const minKalshiMs = config.syncKalshiAppTradesMinIntervalMs;
  const lastKalshi = state.lastKalshiAppSyncAtMs;
  const tooSoon =
    minKalshiMs > 0 &&
    typeof lastKalshi === "number" &&
    nowMs - lastKalshi < minKalshiMs;
  if (tooSoon) return;

  try {
    const syncResult = await syncKalshiAppTradesFromApi();
    state.lastKalshiAppSyncAtMs = nowMs;
    await saveState(state);
    if (syncResult.imported > 0 || syncResult.errors > 0) {
      log.info("Kalshi app trade sync", { ...syncResult });
    }
  } catch (err) {
    log.warn("Kalshi app trade sync failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function dispatchCycleMode(mode: CycleMode, ctx: ReturnType<typeof createCycleContext>): Promise<void> {
  switch (mode) {
    case "manual-pause":
      return runManualPauseCycle(ctx);
    case "idle-minimal":
      return runIdleMinimalCycle(ctx);
    case "idle-heavy":
      return runIdleHeavyCycle(ctx);
    case "full":
      return runFullCycle(ctx);
  }
}

export async function runTradingCycle(
  options?: RunTradingCycleOptions,
): Promise<void> {
  const dryRun = options?.dryRun === true;
  const state: PersistedState = await loadState();

  applyPaperTradeOverride(state.paperTradeOverride);

  const [riskOverrides, riskOverridesByMarket] = await Promise.all([
    loadConfigOverrides(),
    loadConfigOverridesByMarket(),
  ]);

  applyRiskOverrides(riskOverrides);
  resetMomentumEntryGuardsToEnvDefaults();
  resetMomentumPositionSizingToEnvDefaults();

  await maybeAutoResumeFromLossStreak(state, dryRun);

  if (!dryRun && config.spotMovePush.enabled) {
    const cbForSpotMove = getCoinbaseService();
    if (cbForSpotMove) {
      const spotMoveDirty = await maybeNotifySpotPriceMoves(
        state,
        cbForSpotMove,
      );
      if (spotMoveDirty) {
        await saveState(state);
      }
    }
  }

  const nowMs = Date.now();
  await maybeRunKalshiAppSync(state, options, nowMs);

  const tradesSinceIso = computeTradesLowerBoundIso(
    Date.now(),
    config.risk.lossStreakWindowMinutes * 60_000,
    config.momentum.lossCooldownMs,
  );

  await reconcileEntryHoursSchedule(state, Date.now());

  const positions = await loadPositions();
  const riskManager = new RiskManager(state, positions);

  const { mode, hourEt } = selectCycleMode({
    state,
    riskManager,
    dryRun,
    nowMs: Date.now(),
  });

  const ctx = createCycleContext({
    state,
    riskManager,
    riskOverrides,
    riskOverridesByMarket,
    dryRun,
    tradesSinceIso,
    nowMs,
    entryHourEt: hourEt,
  });

  await dispatchCycleMode(mode, ctx);
}

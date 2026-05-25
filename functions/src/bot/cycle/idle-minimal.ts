/**
 * `idle-minimal` covers two slightly different paths in the legacy engine:
 *
 *  - **manual-pause**: bot is paused by the operator (not by entry-hours).
 *    Just enough work to keep dashboards fresh — backfill placeholder titles,
 *    sync the daily P&L, persist state, write status docs. No settlements,
 *    no Kalshi balance refresh, no Coinbase fetch, no market scan.
 *
 *  - **restricted-hours already-ran-this-hour**: the heavy idle pass has
 *    already run in the current ET hour. Same as manual-pause, plus an
 *    opportunistic `checkSettlements` if anything is still open. Still does a
 *    dashboard scan snapshot.
 *
 * Both paths intentionally avoid `dailyRealizedPnlByPrefix` since no entries
 * are being placed and the per-prefix loss gate is only consulted by the
 * executor / strategies (which don't run here).
 */
import { loadTradesForTradingCycle } from "../../persistence/firestore-persistence";
import { addAlerts, saveState } from "../../persistence/firestore-persistence";
import { createLogger } from "../../utils/logger";
import type { Alert } from "../../types";
import type { CycleContext } from "./context";
import { writeStatusDocs } from "./dashboard-projection";
import {
  backfillOpenTitlesFromMarketData,
  checkSettlements,
  fetchScannedMarketsForDashboardSnapshot,
  maybePauseForLossStreak,
  syncDailyNetRealizedPnlFromTrades,
} from "./cycle-shared";

const log = createLogger("trading-engine");

export async function runManualPauseCycle(ctx: CycleContext): Promise<void> {
  log.info("Bot is paused (manual), skipping cycle");
  const trades = await loadTradesForTradingCycle(ctx.tradesSinceIso);
  ctx.trades = trades;

  await backfillOpenTitlesFromMarketData(ctx.riskManager, trades, ctx.dryRun);
  syncDailyNetRealizedPnlFromTrades(ctx.state, trades);
  await saveState(ctx.state);
  await writeStatusDocs(
    ctx.state,
    ctx.riskManager,
    [],
    [],
    ctx.riskOverridesByMarket,
  );
}

export async function runIdleMinimalCycle(ctx: CycleContext): Promise<void> {
  log.info(
    "Restricted entry hours — exits already ran this ET hour; minimal tick",
    { hourEt: ctx.entryHourEt },
  );

  const trades = await loadTradesForTradingCycle(ctx.tradesSinceIso);
  ctx.trades = trades;

  await backfillOpenTitlesFromMarketData(ctx.riskManager, trades, ctx.dryRun);
  syncDailyNetRealizedPnlFromTrades(ctx.state, trades);

  const idleAlerts: Alert[] = [];
  if (!ctx.dryRun) {
    const needsSettlementPoll =
      ctx.riskManager.getPositions().length > 0 ||
      trades.some(
        (t) =>
          t.status === "open" ||
          t.status === "partial" ||
          t.status === "pending",
      );
    if (needsSettlementPoll) {
      const settlementResult = await checkSettlements(ctx.riskManager, trades);
      idleAlerts.push(...settlementResult.alerts);
      await maybePauseForLossStreak(ctx.state, ctx.riskManager, trades);
      syncDailyNetRealizedPnlFromTrades(ctx.state, trades);
    }
  }

  ctx.state.scanCount = (ctx.state.scanCount ?? 0) + 1;
  ctx.state.lastScanAt = new Date().toISOString();
  await saveState(ctx.state);

  const dashboardScannedMinimal =
    await fetchScannedMarketsForDashboardSnapshot();
  await writeStatusDocs(
    ctx.state,
    ctx.riskManager,
    [],
    dashboardScannedMinimal,
    ctx.riskOverridesByMarket,
  );

  if (idleAlerts.length > 0) {
    await addAlerts(idleAlerts);
  }
}

/**
 * `idle-heavy` runs once at the top of every restricted entry hour: full exits
 * + settlements + dashboard snapshot, but no broad market scan or new entries.
 *
 * It builds a narrow `MarketCandidate[]` covering only the open-position
 * tickers (Kalshi market + orderbook), so price-history / Coinbase spot can
 * still feed the exit monitor without paying the cost of a full market scan.
 *
 * After this completes, `state.entryHoursHeavyIdleLastEtHour` is set so the
 * next cycle in the same ET hour routes to `idle-minimal` instead.
 */
import {
  addAlerts,
  loadTradesForTradingCycle,
  saveState,
} from "../../persistence/firestore-persistence";
import { config } from "../../config";
import { checkExits } from "../trade/exit-monitor";
import { StrategyRegistry } from "../strategies/registry";
import { createLogger } from "../../utils/logger";
import type { Alert, PriceSnapshot, SpotSnapshot } from "../../types";
import type { CycleContext } from "./context";
import { writeStatusDocs } from "./dashboard-projection";
import {
  backfillOpenTitlesFromMarketData,
  buildPriceHistoryMap,
  checkSettlements,
  dailyRealizedPnlByPrefix,
  fetchCoinbaseSpotMapForEntryHoursIdle,
  fetchMarketCandidatesForTickers,
  fetchScannedMarketsForDashboardSnapshot,
  getCoinbaseService,
  maybePauseForLossStreak,
  normalizeEnabledStrategies,
  refreshKalshiBalanceIfLive,
  syncDailyNetRealizedPnlFromTrades,
} from "./cycle-shared";

const log = createLogger("trading-engine");

export async function runIdleHeavyCycle(ctx: CycleContext): Promise<void> {
  log.info(
    "Restricted entry hours — skipping broad market scan; running exits/settlements (once this ET hour)",
    { hourEt: ctx.entryHourEt },
  );

  let trades = await loadTradesForTradingCycle(ctx.tradesSinceIso);
  ctx.trades = trades;

  await backfillOpenTitlesFromMarketData(ctx.riskManager, trades, ctx.dryRun);
  ctx.riskManager.setDailyRealizedPnlByPrefix(dailyRealizedPnlByPrefix(trades));
  syncDailyNetRealizedPnlFromTrades(ctx.state, trades);

  const tickers = [
    ...new Set(ctx.riskManager.getPositions().map((p) => p.ticker)),
  ];
  const positionCandidates = await fetchMarketCandidatesForTickers(tickers);

  let priceHistoryMap = new Map<string, PriceSnapshot[]>();
  let peakRoiByTicker = new Map<string, number | null>();
  if (positionCandidates.length > 0) {
    const ph = await buildPriceHistoryMap(positionCandidates);
    priceHistoryMap = ph.priceHistoryMap;
    peakRoiByTicker = ph.peakRoiByTicker;
  }
  ctx.priceHistoryMap = priceHistoryMap;
  ctx.peakRoiByTicker = peakRoiByTicker;

  let spotDataMap: Map<string, SpotSnapshot> | undefined;
  if (positionCandidates.length > 0) {
    const cbIdle = getCoinbaseService();
    spotDataMap = await fetchCoinbaseSpotMapForEntryHoursIdle(
      cbIdle,
      positionCandidates,
    );
  }
  ctx.spotDataMap = spotDataMap;

  const idleAlerts: Alert[] = [];

  if (
    !ctx.dryRun &&
    config.exit.enabled &&
    (!ctx.state.paused || ctx.state.pausedByEntryHours)
  ) {
    const exitResult = await checkExits(
      ctx.riskManager,
      priceHistoryMap,
      trades,
      spotDataMap,
      ctx.riskOverridesByMarket,
      peakRoiByTicker,
    );
    idleAlerts.push(...exitResult.alerts);
    trades = exitResult.updatedTrades;
    ctx.trades = trades;
  }

  if (!ctx.dryRun) {
    const settlementResult = await checkSettlements(ctx.riskManager, trades);
    idleAlerts.push(...settlementResult.alerts);
    await maybePauseForLossStreak(ctx.state, ctx.riskManager, trades);
  }

  ctx.state.scanCount = (ctx.state.scanCount ?? 0) + 1;
  ctx.state.lastScanAt = new Date().toISOString();
  ctx.state.enabledStrategies = new StrategyRegistry(
    normalizeEnabledStrategies(ctx.state.enabledStrategies),
  ).getEnabledIds();

  syncDailyNetRealizedPnlFromTrades(ctx.state, trades);
  ctx.state.entryHoursHeavyIdleLastEtHour = ctx.entryHourEt;
  await Promise.all([
    saveState(ctx.state),
    refreshKalshiBalanceIfLive(ctx.riskManager),
  ]);

  const dashboardScannedIdle =
    await fetchScannedMarketsForDashboardSnapshot();
  await writeStatusDocs(
    ctx.state,
    ctx.riskManager,
    [],
    dashboardScannedIdle,
    ctx.riskOverridesByMarket,
  );

  if (idleAlerts.length > 0) {
    await addAlerts(idleAlerts);
  }

  log.info(
    ctx.dryRun
      ? "Trading cycle complete (restricted entry hours idle, dry run)"
      : "Trading cycle complete (restricted entry hours idle)",
    {
      scanCount: ctx.state.scanCount,
      positionTickers: tickers.length,
      alerts: idleAlerts.length,
      hourEt: ctx.entryHourEt,
    },
  );
}

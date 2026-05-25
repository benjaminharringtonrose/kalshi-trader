/**
 * `full-cycle` is the default trading path: market scan → strategy evaluation
 * → entries → exits → settlements.
 *
 * Returns early without writing a "scanned markets" snapshot if the open-markets
 * fetch fails or no candidates have orderbooks. Status-doc writes always happen
 * so the dashboard stays fresh even on quiet cycles.
 */
import {
  addAlerts,
  loadTradeTailForAiSequence,
  loadTradesForTradingCycle,
  saveState,
} from "../../persistence/firestore-persistence";
import { config } from "../../config";
import {
  fetchOpenMarkets,
  tradeableMarketsForActiveStrategies,
  fetchOrderbooksForMarkets,
} from "../market/scanner";
import { buildScannedMarket } from "../market/scanned-market";
import { executeTrade } from "../trade/executor";
import { checkExits } from "../trade/exit-monitor";
import { StrategyRegistry } from "../strategies/registry";
import { createLogger } from "../../utils/logger";
import type { Alert, ScannedMarket, Signal } from "../../types";
import type { CycleContext } from "./context";
import { writeStatusDocs } from "./dashboard-projection";
import {
  backfillOpenTitlesFromMarketData,
  buildPriceHistoryMap,
  checkSettlements,
  dailyRealizedPnlByPrefix,
  fetchCoinbaseSpotMapForFullCycle,
  getCoinbaseService,
  maybePauseForLossStreak,
  normalizeEnabledStrategies,
  refreshKalshiBalanceIfLive,
  riskCfgForTicker,
  syncDailyNetRealizedPnlFromTrades,
} from "./cycle-shared";

const log = createLogger("trading-engine");

export async function runFullCycle(ctx: CycleContext): Promise<void> {
  const strategyRegistry = new StrategyRegistry(
    normalizeEnabledStrategies(ctx.state.enabledStrategies),
  );

  let allMarkets;
  try {
    allMarkets = await fetchOpenMarkets();
  } catch (err) {
    log.error("Failed to fetch open markets", {
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  const filtered = tradeableMarketsForActiveStrategies(allMarkets);
  const candidates = await fetchOrderbooksForMarkets(filtered);

  if (allMarkets.length > filtered.length) {
    log.warn("[BUY-PRECHECK-REASON] markets filtered before strategy", {
      openMarkets: allMarkets.length,
      tradeableAfterFilters: filtered.length,
      dropped: allMarkets.length - filtered.length,
    });
  }

  if (filtered.length > candidates.length) {
    log.warn("[BUY-PRECHECK-REASON] missing orderbooks before strategy", {
      tradeableAfterFilters: filtered.length,
      withOrderbooks: candidates.length,
      dropped: filtered.length - candidates.length,
    });
  }

  if (candidates.length === 0) {
    log.info("No candidates with orderbooks");
    const trades = await loadTradesForTradingCycle(ctx.tradesSinceIso);
    ctx.trades = trades;
    await backfillOpenTitlesFromMarketData(ctx.riskManager, trades, ctx.dryRun);
    syncDailyNetRealizedPnlFromTrades(ctx.state, trades);
    await Promise.all([
      saveState(ctx.state),
      writeStatusDocs(
        ctx.state,
        ctx.riskManager,
        [],
        [],
        ctx.riskOverridesByMarket,
      ),
    ]);
    return;
  }

  const { priceHistoryMap, peakRoiByTicker } =
    await buildPriceHistoryMap(candidates);
  ctx.priceHistoryMap = priceHistoryMap;
  ctx.peakRoiByTicker = peakRoiByTicker;

  const scannedMarkets: ScannedMarket[] = [];
  const currentPositions = ctx.riskManager.getPositions();

  for (const candidate of candidates) {
    scannedMarkets.push(buildScannedMarket(candidate));
  }

  const cb = getCoinbaseService();

  const [spotDataMap, tradesLoaded] = await Promise.all([
    fetchCoinbaseSpotMapForFullCycle(cb, candidates),
    loadTradesForTradingCycle(ctx.tradesSinceIso),
  ]);
  ctx.spotDataMap = spotDataMap;

  let trades = tradesLoaded;
  ctx.trades = trades;
  await backfillOpenTitlesFromMarketData(ctx.riskManager, trades, ctx.dryRun);

  ctx.riskManager.setDailyRealizedPnlByPrefix(
    dailyRealizedPnlByPrefix(trades),
  );

  syncDailyNetRealizedPnlFromTrades(ctx.state, trades);

  const signals: Signal[] = strategyRegistry.evaluate(
    candidates,
    currentPositions,
    priceHistoryMap,
    trades,
    spotDataMap,
    ctx.riskOverridesByMarket,
    ctx.state.scanCount ?? 0,
  );

  const allAlerts: Alert[] = [];

  if (!ctx.dryRun) {
    // Hoisted out of executor — load the AI sequence tail once per cycle
    // instead of once per signal.
    if (ctx.aiPriorTrades === null && signals.length > 0) {
      try {
        ctx.aiPriorTrades = await loadTradeTailForAiSequence(
          Math.max(0, config.aiModel.sequenceLength - 1),
        );
      } catch (err) {
        log.warn("AI prior trades preload failed; falling back to per-signal loads", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    for (const signal of signals) {
      if (ctx.riskManager.isPaused()) break;
      const result = await executeTrade(
        signal,
        ctx.riskManager,
        ctx.state.scanCount ?? 0,
        riskCfgForTicker(),
        ctx.aiPriorTrades ?? undefined,
      );
      allAlerts.push(...result.alerts);
      if (result.trade) {
        trades.unshift(result.trade);
      }
      if (result.shouldPause) {
        ctx.riskManager.setPaused(true);
        break;
      }
    }

    if (config.exit.enabled && !ctx.riskManager.isPaused()) {
      const exitResult = await checkExits(
        ctx.riskManager,
        priceHistoryMap,
        trades,
        spotDataMap,
        ctx.riskOverridesByMarket,
        peakRoiByTicker,
      );
      allAlerts.push(...exitResult.alerts);
    }

    const settlementResult = await checkSettlements(ctx.riskManager, trades);
    allAlerts.push(...settlementResult.alerts);

    await maybePauseForLossStreak(ctx.state, ctx.riskManager, trades);
  }

  ctx.state.scanCount = (ctx.state.scanCount ?? 0) + 1;
  ctx.state.lastScanAt = new Date().toISOString();
  ctx.state.enabledStrategies = strategyRegistry.getEnabledIds();

  syncDailyNetRealizedPnlFromTrades(ctx.state, trades);
  await Promise.all([
    saveState(ctx.state),
    refreshKalshiBalanceIfLive(ctx.riskManager),
  ]);

  await writeStatusDocs(
    ctx.state,
    ctx.riskManager,
    signals,
    scannedMarkets,
    ctx.riskOverridesByMarket,
  );

  if (allAlerts.length > 0) {
    await addAlerts(allAlerts);
  }

  log.info(
    ctx.dryRun ? "Trading cycle complete (dry run)" : "Trading cycle complete",
    {
      scanCount: ctx.state.scanCount,
      candidates: candidates.length,
      signals: signals.length,
      alerts: allAlerts.length,
    },
  );
}

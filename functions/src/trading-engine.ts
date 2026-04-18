import { v4 as uuidv4 } from "uuid";
import { config, applyPaperTradeOverride, applyRiskOverrides } from "./config";
import { getMarketApi, getPortfolioApi } from "./kalshi-client";
import { validateGetMarketResponse } from "./kalshi-response-validation";
import {
  fetchOpenMarkets,
  tradeableMarketsForActiveStrategies,
  fetchOrderbooksForMarkets,
  type MarketCandidate,
} from "./scanner";
import { evaluateCandidate } from "./evaluator";
import { mergeStrategyConfigsForTicker } from "./strategies/ev-directional";
import { executeTrade } from "./executor";
import { checkExits } from "./exit-monitor";
import { RiskManager } from "./risk";
import { StrategyRegistry } from "./strategies/registry";
import type {
  PersistedState,
  OpenPosition,
  TradeRecord,
  Alert,
  Signal,
  ScannedMarket,
  PriceSnapshot,
  BuyDeferralRecord,
} from "./types";
import {
  loadState,
  saveState,
  loadPositions,
  loadTrades,
  deletePosition,
  updateTrade,
  saveRisk,
  saveConfig,
  saveSignalsAndScanned,
  addAlerts,
  loadPriceHistory,
  savePriceHistory,
  loadConfigOverrides,
  loadConfigOverridesByMarket,
  appendBuyDeferrals,
  type RiskOverridesByMarket,
} from "./firestore-persistence";
import { CoinbaseService } from "./coinbase-service";
import { PolymarketService } from "./polymarket-service";
import type { SpotSnapshot, PolymarketSnapshot } from "./types";
import { recordActivity, riskContext } from "./activity-log";
import { createLogger } from "./logger";
import { sumSettledPnlForUtcDay } from "./pnl-utils";
import { formatTickerShort } from "./ticker-display";
import { evaluateLossStreakPause } from "./loss-streak-pause";

const log = createLogger("trading-engine");

function assetPrefixFromTicker(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  return first.replace(/\d+[Mm]$/, "") || first;
}

function riskCfgForTicker(
  ticker: string,
  riskOverridesByMarket: RiskOverridesByMarket,
): {
  maxPositionSize: number;
  maxOpenPositions: number;
  dailyLossLimit: number;
  totalCapitalLimit: number;
} {
  const ov =
    riskOverridesByMarket[
      assetPrefixFromTicker(ticker) as keyof RiskOverridesByMarket
    ];
  return {
    maxPositionSize: ov?.maxPositionSize ?? config.risk.maxPositionSize,
    // Global-only: max open positions is bot-wide, not per-market.
    maxOpenPositions: config.risk.maxOpenPositions,
    dailyLossLimit: ov?.dailyLossLimit ?? config.risk.dailyLossLimit,
    // Global-only: total capital limit is bot-wide, not per-market.
    totalCapitalLimit: config.risk.totalCapitalLimit,
  };
}

function dailyRealizedPnlByPrefix(trades: TradeRecord[]): Map<string, number> {
  const today = new Date().toISOString().slice(0, 10);
  const out = new Map<string, number>();
  for (const t of trades) {
    if (t.status !== "settled" || t.pnl === null || !t.settledAt) continue;
    const settledDay = new Date(t.settledAt).toISOString().slice(0, 10);
    if (settledDay !== today) continue;
    const p = assetPrefixFromTicker(t.ticker);
    out.set(p, (out.get(p) ?? 0) + t.pnl);
  }
  return out;
}

let coinbaseService: CoinbaseService | null = null;

function getCoinbaseService(): CoinbaseService | null {
  if (!config.coinbase.enabled) return null;
  if (!coinbaseService) coinbaseService = new CoinbaseService();
  return coinbaseService;
}

let polymarketService: PolymarketService | null = null;

function getPolymarketService(): PolymarketService | null {
  if (!config.polymarket.enabled) return null;
  if (!polymarketService) polymarketService = new PolymarketService();
  return polymarketService;
}

/** Firestore may still list legacy `momentum` after strategy rename. */
function normalizeEnabledStrategies(ids: string[] | undefined): string[] {
  const base = ids?.length ? ids : ["custom"];
  return base.map((id) => (id === "momentum" ? "custom" : id));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function buildPriceHistoryMap(
  candidates: MarketCandidate[],
): Promise<Map<string, PriceSnapshot[]>> {
  const map = new Map<string, PriceSnapshot[]>();
  const now = Date.now();

  for (const { market, orderbook } of candidates) {
    const { bestYesBid, bestNoBid } = orderbook;
    if (!bestYesBid || !bestNoBid) continue;

    const existing = await loadPriceHistory(market.ticker);
    const snapshot: PriceSnapshot = {
      bestYesBid: bestYesBid.price,
      bestNoBid: bestNoBid.price,
      impliedYesAsk: 1.0 - bestNoBid.price,
      impliedNoAsk: 1.0 - bestYesBid.price,
      timestamp: now,
    };

    existing.push(snapshot);
    const trimmed = existing.length > 20 ? existing.slice(-20) : existing;
    await savePriceHistory(market.ticker, trimmed);
    map.set(market.ticker, trimmed);
  }

  return map;
}

/**
 * Query Kalshi's settlements API for the real revenue/cost on a settled position.
 * Returns { pnl, revenue, cost } or null if the data isn't available yet.
 */
async function fetchRealSettlementPnl(ticker: string): Promise<{
  pnl: number;
  revenueDollars: number;
  costDollars: number;
} | null> {
  try {
    const res = await getPortfolioApi().getSettlements(
      undefined,
      undefined,
      ticker,
    );
    const settlements = res.data.settlements ?? [];
    const s = settlements.find((x) => x.ticker === ticker);
    if (!s) return null;

    const revRaw = s.revenue;
    if (typeof revRaw !== "number" || !Number.isFinite(revRaw)) {
      log.warn("Kalshi settlement missing revenue — ignoring", { ticker });
      return null;
    }
    const revenueDollars = revRaw / 100;
    const y = parseFloat(String(s.yes_total_cost_dollars ?? ""));
    const n = parseFloat(String(s.no_total_cost_dollars ?? ""));
    if (!Number.isFinite(y) || !Number.isFinite(n)) {
      log.warn("Kalshi settlement missing cost fields — ignoring", {
        ticker,
        yes_total_cost_dollars: s.yes_total_cost_dollars,
        no_total_cost_dollars: s.no_total_cost_dollars,
      });
      return null;
    }
    const costDollars = y + n;
    const pnl = Math.round((revenueDollars - costDollars) * 100) / 100;
    if (!Number.isFinite(pnl)) {
      return null;
    }
    return { pnl, revenueDollars, costDollars };
  } catch (err) {
    log.warn("Failed to fetch real settlement from Kalshi", {
      ticker,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function computePositionSettlementPnl(
  pos: OpenPosition,
  result: "yes" | "no",
): number {
  return (
    Math.round(
      ((result === "yes" ? pos.yesContracts : pos.noContracts) -
        pos.totalCost) *
        100,
    ) / 100
  );
}

function computeTradeSettlementPnl(
  trade: TradeRecord,
  result: "yes" | "no",
): number {
  const payout = result === "yes" ? trade.yesContracts : trade.noContracts;
  return Math.round((payout - trade.totalCost) * 100) / 100;
}

async function checkSettlements(
  riskManager: RiskManager,
): Promise<{ alerts: Alert[] }> {
  const positions = await loadPositions();
  const trades = await loadTrades();
  const alerts: Alert[] = [];

  for (const pos of positions) {
    try {
      const resp = await getMarketApi().getMarket(pos.ticker);
      const { market } = validateGetMarketResponse(resp.data);

      const isSettled =
        market.status === "finalized" ||
        market.status === "determined" ||
        (market.result !== undefined && market.result !== "");

      if (!isSettled) continue;

      const result = market.result;
      if (result !== "yes" && result !== "no") continue;

      const computedPnl = computePositionSettlementPnl(pos, result);

      let pnl = computedPnl;
      let pnlSource = "computed";

      if (!config.paperTrade) {
        const real = await fetchRealSettlementPnl(pos.ticker);
        if (real) {
          if (Math.abs(pnl - computedPnl) > 0.01) {
            log.warn("Settlement P&L mismatch — using Kalshi value", {
              ticker: pos.ticker,
              kalshiPnl: real.pnl.toFixed(2),
              computedPnl: computedPnl.toFixed(2),
              kalshiRevenue: real.revenueDollars.toFixed(2),
              kalshiCost: real.costDollars.toFixed(2),
              storedCost: pos.totalCost.toFixed(2),
            });
          }
        } else {
          log.warn(
            "Kalshi settlement data not available — falling back to computed P&L",
            {
              ticker: pos.ticker,
              computedPnl: computedPnl.toFixed(2),
            },
          );
        }
      }

      log.info("Position settled", {
        ticker: pos.ticker,
        result,
        pnl: pnl.toFixed(2),
        pnlSource,
      });

      const openTrades = trades.filter(
        (t) => t.ticker === pos.ticker && t.status === "open",
      );
      if (openTrades.length === 0) {
        log.error(
          "Settlement: Kalshi shows result but no open trades for ticker — skip delete to avoid orphan trades",
          { ticker: pos.ticker },
        );
        continue;
      }
      const totalTradesCost = openTrades.reduce(
        (sum, t) => sum + t.totalCost,
        0,
      );

      for (const trade of openTrades) {
        let tradePnl: number;
        if (openTrades.length === 1) {
          tradePnl = pnl;
        } else {
          const costShare =
            totalTradesCost > 0
              ? trade.totalCost / totalTradesCost
              : 1 / openTrades.length;
          tradePnl = Math.round(pnl * costShare * 100) / 100;
        }
        await updateTrade(trade.id, {
          status: "settled",
          pnl: tradePnl,
          settledAt: new Date().toISOString(),
        });
      }

      await deletePosition(pos.ticker);
      await riskManager.recordSettlement(pnl, pos.totalCost);
      riskManager.removePosition(pos.ticker);

      await recordActivity({
        kind: "settlement",
        ticker: pos.ticker,
        title: pos.title,
        reason: `settlement:${result}`,
        pnl,
        side: "both",
        yesContracts: pos.yesContracts,
        noContracts: pos.noContracts,
        totalCost: pos.totalCost,
        context: {
          result,
          pnlSource,
          marketStatus: market.status,
          openTradeCount: openTrades.length,
          openTradeIds: openTrades.map((t) => t.id),
          entryReasons: openTrades.map((t) => t.entryReason ?? null),
          strategies: openTrades.map((t) => t.strategy ?? null),
          edgePcts: openTrades.map((t) => t.edgePct),
          ...riskContext(riskManager),
        },
      });

      alerts.push({
        id: uuidv4(),
        severity: pnl >= 0 ? "success" : "warning",
        message: `Position settled: ${formatTickerShort(pos.ticker)} → ${result.toUpperCase()} | P&L: $${pnl.toFixed(2)}`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      log.warn("Failed to check settlement", {
        ticker: pos.ticker,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const nullPnlTrades = trades.filter(
    (t) => t.status === "settled" && t.pnl === null,
  );
  if (nullPnlTrades.length > 0) {
    const marketCache = new Map<string, string>();
    for (const trade of nullPnlTrades) {
      try {
        let result = marketCache.get(trade.ticker);
        if (!result) {
          const resp = await getMarketApi().getMarket(trade.ticker);
          const { market } = validateGetMarketResponse(resp.data);
          result = market.result ?? "";
          if (result) marketCache.set(trade.ticker, result);
        }
        if (result === "yes" || result === "no") {
          const tradePnl = computeTradeSettlementPnl(trade, result);

          await updateTrade(trade.id, { pnl: tradePnl });
          log.info("Backfilled P&L for settled trade", {
            tradeId: trade.id,
            ticker: trade.ticker,
            result,
            pnl: tradePnl.toFixed(2),
          });
        }
      } catch (err) {
        log.warn("Failed to backfill P&L", {
          tradeId: trade.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  return { alerts };
}

/**
 * Reconcile P&L for all settled trades against market result + stored trade cost.
 * Updates Firestore trade docs where the stored P&L differs from expected payout-minus-cost.
 */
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
  const settled = trades.filter((t) => t.status === "settled");

  const tickerGroups = new Map<string, typeof settled>();
  for (const t of settled) {
    const group = tickerGroups.get(t.ticker) ?? [];
    group.push(t);
    tickerGroups.set(t.ticker, group);
  }

  let checked = 0;
  let updated = 0;
  let skipped = 0;
  const details: {
    tradeId: string;
    ticker: string;
    oldPnl: number;
    newPnl: number;
  }[] = [];

  for (const [ticker, tickerTrades] of tickerGroups) {
    checked += tickerTrades.length;
    let result: string | null = null;
    try {
      const resp = await getMarketApi().getMarket(ticker);
      const { market } = validateGetMarketResponse(resp.data);
      result = market.result ?? null;
    } catch (err) {
      skipped += tickerTrades.length;
      log.debug("Reconcile: failed to load market result", {
        ticker,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    if (result !== "yes" && result !== "no") {
      skipped += tickerTrades.length;
      log.debug("Reconcile: market result unavailable", { ticker, result });
      continue;
    }

    for (const trade of tickerTrades) {
      const newPnl = computeTradeSettlementPnl(trade, result);

      const oldPnl = trade.pnl ?? 0;
      if (Math.abs(newPnl - oldPnl) < 0.005) continue;

      await updateTrade(trade.id, { pnl: newPnl });
      updated++;
      details.push({ tradeId: trade.id, ticker, oldPnl, newPnl });
      log.info("Reconcile: updated trade P&L", {
        tradeId: trade.id,
        ticker,
        oldPnl: oldPnl.toFixed(2),
        newPnl: newPnl.toFixed(2),
      });
    }
  }

  log.info("Reconciliation complete", {
    checked,
    updated,
    skipped,
    tickers: tickerGroups.size,
  });

  const state = await loadState();
  const tradesAfter = await loadTrades();
  state.dailyNetRealizedPnl = sumSettledPnlForUtcDay(tradesAfter);
  await saveState(state);
  const openPositions = await loadPositions();
  await saveRisk(new RiskManager(state, openPositions).getStatus());

  return { checked, updated, skipped, details };
}

async function syncDailyNetRealizedPnlFromTrades(
  state: PersistedState,
): Promise<void> {
  const trades = await loadTrades();
  state.dailyNetRealizedPnl = sumSettledPnlForUtcDay(trades);
}

async function maybePauseForLossStreak(
  state: PersistedState,
  riskManager: RiskManager,
): Promise<void> {
  if (!config.risk.lossStreakPauseEnabled || riskManager.isPaused()) return;
  const minLosses = config.risk.lossStreakMinLosses;
  const windowMs = config.risk.lossStreakWindowMinutes * 60_000;
  const maxRollingLossAmount = config.risk.lossStreakMaxLossAmount;
  if ((minLosses < 1 && maxRollingLossAmount <= 0) || windowMs < 60_000) return;

  const trades = await loadTrades();
  const {
    lossCount,
    rollingLossAmount,
    countTriggered,
    amountTriggered,
    shouldPause,
    sampleTickers,
  } = evaluateLossStreakPause(trades, {
    nowMs: Date.now(),
    windowMs,
    minLosses,
    maxRollingLossAmount,
    isPaperMode: config.paperTrade,
    settledAfterMs: state.lossStreakResumeAfterMs,
  });

  if (!shouldPause) return;

  await riskManager.setPaused(true);
  const sample =
    sampleTickers.length > 0 ? ` (${sampleTickers.join(", ")})` : "";
  await addAlerts([
    {
    id: uuidv4(),
    severity: "critical",
    message: `Loss-streak auto-pause: ${lossCount} losses/$${rollingLossAmount.toFixed(2)} in ${config.risk.lossStreakWindowMinutes} min (need ≥${minLosses} losses or ≥$${maxRollingLossAmount.toFixed(2)} loss; triggered: ${countTriggered ? "count" : ""}${countTriggered && amountTriggered ? "+" : ""}${amountTriggered ? "amount" : ""})${sample}`,
    timestamp: new Date().toISOString(),
    },
  ]);
}

export async function runTradingCycle(): Promise<void> {
  const state: PersistedState = await loadState();

  applyPaperTradeOverride(state.paperTradeOverride);

  const riskOverrides = await loadConfigOverrides();
  const riskOverridesByMarket = await loadConfigOverridesByMarket();

  applyRiskOverrides(riskOverrides);

  const positions = await loadPositions();
  const riskManager = new RiskManager(state, positions);

  if (riskManager.isPaused()) {
    log.info("Bot is paused, skipping cycle");
    await syncDailyNetRealizedPnlFromTrades(state);
    await saveState(state);
    await writeStatusDocs(state, riskManager, [], [], riskOverridesByMarket);
    return;
  }

  const strategyRegistry = new StrategyRegistry(
    normalizeEnabledStrategies(state.enabledStrategies),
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
    await syncDailyNetRealizedPnlFromTrades(state);
    await saveState(state);
    await writeStatusDocs(state, riskManager, [], [], riskOverridesByMarket);
    return;
  }

  const priceHistoryMap = await buildPriceHistoryMap(candidates);

  const scannedMarkets: ScannedMarket[] = [];
  const currentPositions = riskManager.getPositions();

  for (const candidate of candidates) {
    const { signalCfg } = mergeStrategyConfigsForTicker(
      candidate.market.ticker,
      riskOverridesByMarket,
    );
    const { scanned } = evaluateCandidate(
      candidate,
      currentPositions,
      signalCfg,
    );
    scannedMarkets.push(scanned);
  }

  let spotDataMap: Map<string, SpotSnapshot> | undefined;
  const cb = getCoinbaseService();

  if (cb) {
    try {
      const prefixes = [
        ...new Set(
          candidates.map((c) => assetPrefixFromTicker(c.market.ticker)),
        ),
      ];
      spotDataMap = await cb.buildSpotDataMap(prefixes);
    } catch (err) {
      log.warn("Coinbase spot data fetch failed, continuing without", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  let polymarketMap: Map<string, PolymarketSnapshot> | undefined;
  const pm = getPolymarketService();

  if (pm) {
    log.info("Polymarket cross-check (engine): fetching", {
      candidateCount: candidates.length,
    });
    try {
      polymarketMap = await pm.buildPolymarketMap(candidates);
      log.info("Polymarket cross-check (engine): ok", {
        matchCount: polymarketMap.size,
      });
    } catch (err) {
      log.warn("Polymarket cross-check failed, continuing without", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const recentTrades = await loadTrades();

  riskManager.setDailyRealizedPnlByPrefix(
    dailyRealizedPnlByPrefix(recentTrades),
  );

  state.dailyNetRealizedPnl = sumSettledPnlForUtcDay(recentTrades);

  const buyDeferrals: BuyDeferralRecord[] = [];

  const signals: Signal[] = strategyRegistry.evaluate(
    candidates,
    currentPositions,
    priceHistoryMap,
    recentTrades,
    spotDataMap,
    polymarketMap,
    riskOverridesByMarket,
    state.scanCount ?? 0,
    buyDeferrals,
  );

  const allAlerts: Alert[] = [];

  if (buyDeferrals.length > 0) {
    try {
      await appendBuyDeferrals(buyDeferrals, {
        scanCount: state.scanCount ?? 0,
        paperTrade: config.paperTrade,
        strategyId: "custom",
      });
    } catch (err) {
      log.warn("Failed to persist buy deferrals", {
        count: buyDeferrals.length,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  for (const signal of signals) {
    if (riskManager.isPaused()) break;
    const result = await executeTrade(
      signal,
      riskManager,
      state.scanCount ?? 0,
      riskCfgForTicker(signal.ticker, riskOverridesByMarket),
    );
    allAlerts.push(...result.alerts);
    if (result.shouldPause) {
      await riskManager.setPaused(true);
      break;
    }
  }

  if (config.exit.enabled && !riskManager.isPaused()) {
    const exitResult = await checkExits(
      riskManager,
      priceHistoryMap,
      spotDataMap,
      riskOverridesByMarket,
    );
    allAlerts.push(...exitResult.alerts);
  }

  const settlementResult = await checkSettlements(riskManager);

  allAlerts.push(...settlementResult.alerts);

  await maybePauseForLossStreak(state, riskManager);

  state.scanCount = (state.scanCount ?? 0) + 1;
  state.lastScanAt = new Date().toISOString();
  state.enabledStrategies = strategyRegistry.getEnabledIds();

  await syncDailyNetRealizedPnlFromTrades(state);
  await saveState(state);

  if (!config.paperTrade) {
    try {
      const bal = await getPortfolioApi().getBalance();
      riskManager.setKalshiBalance(bal.data.balance);
    } catch (err) {
      log.warn("Failed to fetch Kalshi balance", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  await writeStatusDocs(
    state,
    riskManager,
    signals,
    scannedMarkets,
    riskOverridesByMarket,
  );

  if (allAlerts.length > 0) {
    await addAlerts(allAlerts);
  }

  log.info("Trading cycle complete", {
    scanCount: state.scanCount,
    candidates: candidates.length,
    signals: signals.length,
    alerts: allAlerts.length,
  });
}

async function writeStatusDocs(
  state: PersistedState,
  riskManager: RiskManager,
  signals: Signal[],
  scannedMarkets: ScannedMarket[],
  riskOverridesByMarket: RiskOverridesByMarket,
): Promise<void> {
  await saveRisk(riskManager.getStatus());

  await saveConfig({
    scanIntervalMs: config.scanIntervalMs,
    minEdgePct: config.signal.minEdgePct,
    minVolume: config.signal.minVolume,
    minCloseHours: config.signal.minCloseHours,
    shortTermOnly: config.signal.shortTermOnly,
    shortTermMaxCloseHours: config.signal.shortTermMaxCloseHours,
    shortTermMinCloseMinutes: config.signal.shortTermMinCloseMinutes,
    minMinutesAfterOpen: config.signal.minMinutesAfterOpen,
    coinFlipMaxMidDeviation: config.signal.coinFlipMaxMidDeviation,
    minMinutesBeforeClose: config.signal.minMinutesBeforeClose,
    maxMinutesToClose: config.signal.maxMinutesToClose,
    minLegImpliedAsk: config.signal.minLegImpliedAsk,
    disabledEntryHoursEt: [...config.signal.disabledEntryHoursEt],
    entryHoursStrictModeEnabled: config.signal.entryHoursStrictModeEnabled,
    entryHoursStrictMinStrikeDistancePct:
      config.signal.entryHoursStrictMinStrikeDistancePct,
    maxPositionSize: config.risk.maxPositionSize,
    maxOpenPositions: config.risk.maxOpenPositions,
    dailyLossLimit: config.risk.dailyLossLimit,
    totalCapitalLimit: config.risk.totalCapitalLimit,
    lossStreakPauseEnabled: config.risk.lossStreakPauseEnabled,
    lossStreakMinLosses: config.risk.lossStreakMinLosses,
    lossStreakWindowMinutes: config.risk.lossStreakWindowMinutes,
    lossStreakMaxLossAmount: config.risk.lossStreakMaxLossAmount,
    paperTrade: config.paperTrade,
    minStrikeDistancePct: config.momentum.minStrikeDistancePct,
    autoStrikeDistance: config.momentum.autoStrikeDistance,
    autoStrikeDistanceAtrMultiple:
      config.momentum.autoStrikeDistanceAtrMultiple,
    positionSizingMode: config.momentum.positionSizingMode,
    positionSizingTrendWeight: config.momentum.positionSizingTrendWeight,
    positionSizingSpreadRef: config.momentum.positionSizingSpreadRef,
    maxSpread: config.momentum.maxSpread,
    maxDirectionalSpread: config.momentum.maxDirectionalSpread,
    minDisplacement: config.momentum.minDisplacement,
    minTrendStrength: config.momentum.minTrendStrength,
    minEntryImpliedAsk: config.momentum.minEntryImpliedAsk,
    maxEntryImpliedAsk: config.momentum.maxEntryImpliedAsk,
    cheapEntryMaxImpliedAsk: config.momentum.cheapEntryMaxImpliedAsk,
    cheapEntryMinEdgeMultiplier: config.momentum.cheapEntryMinEdgeMultiplier,
    cheapEntryMinTrendStrengthMultiplier:
      config.momentum.cheapEntryMinTrendStrengthMultiplier,
    topUpEnabled: config.momentum.topUpEnabled,
    topUpMinSpotVsStrikePct: config.momentum.topUpMinSpotVsStrikePct,
    topUpCooldownSec: Math.max(
      0,
      Math.round(config.momentum.topUpCooldownMs / 1000),
    ),
    topUpMinCyclesSinceOpen: config.momentum.topUpMinCyclesSinceOpen,
    topUpMinMinutesSinceFirstOpen: Math.max(
      0,
      Math.round(config.momentum.topUpMinMsSinceFirstOpen / 60_000),
    ),
    topUpMaxCount: config.momentum.topUpMaxCount,
    topUpEdgeMultiplier: config.momentum.topUpEdgeMultiplier,
    topUpTrendMultiplier: config.momentum.topUpTrendMultiplier,
    topUpMaxMinutesToClose: config.momentum.topUpMaxMinutesToClose,
    earlyTakeProfitEnabled: config.exit.earlyTakeProfitEnabled,
    earlyTakeProfitPrice: config.exit.earlyTakeProfitPrice,
    earlyTakeProfitMinMinutesLeft: config.exit.earlyTakeProfitMinMinutesLeft,
    earlyTakeProfitMaxSpotDistancePct:
      config.exit.earlyTakeProfitMaxSpotDistancePct,
    earlyCutLossEnabled: config.exit.earlyCutLossEnabled,
    earlyCutLossPrice: config.exit.earlyCutLossPrice,
    earlyCutLossMinMinutesLeft: config.exit.earlyCutLossMinMinutesLeft,
    exitMonitorEnabled: config.exit.enabled,
    stopLossPct: config.exit.stopLossPct,
    stopLossSpotProximityPct: config.exit.stopLossSpotProximityPct,
    cryptoEventPrefixes: [...config.markets.cryptoEventPrefixes],
    highEdgeDeferEnabled: config.momentum.highEdgeDeferEnabled,
    highEdgeDeferMinEdgePct: config.momentum.highEdgeDeferMinEdgePct,
    highEdgeDeferMaxMarketAgeMinutes:
      config.momentum.highEdgeDeferMaxMarketAgeMinutes,
    highEdgeDeferMinSpread: config.momentum.highEdgeDeferMinSpread,
    highEdgeDeferThinHistoryExtraSnapshots:
      config.momentum.highEdgeDeferThinHistoryExtraSnapshots,
    perMarketOverrides: riskOverridesByMarket,
  });

  await saveSignalsAndScanned(signals, scannedMarkets);
}

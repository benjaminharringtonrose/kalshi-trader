import { v4 as uuidv4 } from "uuid";
import { getOrdersApi, getPortfolioApi } from "../../services/kalshi-client";
import { clampAiDecisionMultiplier, config } from "../../config";
import type { RiskManager } from "../policy/risk";
import type { Signal, TradeRecord, OpenPosition, Alert, TradeSide } from "../../types";
import {
  loadTradeTailForAiSequence,
  savePosition,
  saveTrade,
} from "../../persistence/firestore-persistence";
import { createLogger } from "../../utils/logger";
import { retry, RetryPredicateRejectedError } from "../../utils/retry";
import { apiErrorLogFields, formatApiError } from "../../services/kalshi-api-error";
import { formatTickerShort, formatTickerShortPadded } from "../../utils/ticker-display";
import { predictTradeOutcome, type TradeAiPrediction } from "../../ml/gru-inference";
import { aiShadowWouldBlockEntry } from "../../ml/ai-gate";
import {
  kalshiSidePriceCentsError,
  parseKalshiOrderDollars,
  priceDollarsToKalshiCents,
} from "../../services/kalshi-order-params";

const log = createLogger("executor");
const MIN_ESTIMATED_PNL_DOLLARS = 0.5;

/** IOC directional buys: accept only if at least this many contracts fill (else retry). Capped by requested size. */
const IOC_MIN_FILLED_CONTRACTS = 5;

/** IOC `createOrder` retries (throws or low fill). 2 attempts ⇒ one backoff (500ms) vs 3 ⇒ 500+1000ms. */
const IOC_ORDER_MAX_ATTEMPTS = 2;

function iocMinFilledRequired(requestedContracts: number): number {
  return Math.max(1, Math.min(IOC_MIN_FILLED_CONTRACTS, Math.floor(requestedContracts)));
}

function directionalOrderFilledCount(order: unknown, requestedContracts: number): number {
  if (!order || typeof order !== "object") return 0;
  const o = order as Record<string, unknown>;
  const fp = o.fill_count_fp;
  if (typeof fp === "string" && fp.length > 0) {
    return Math.floor(parseFloat(fp));
  }
  if (o.status === "executed") return requestedContracts;
  return 0;
}

function orderResponseLogFields(order: unknown, requestedContracts: number): Record<string, unknown> {
  if (!order || typeof order !== "object") return {};
  const o = order as Record<string, unknown>;
  return {
    orderStatus: o.status,
    fill_count_fp: o.fill_count_fp,
    remaining_count_fp: o.remaining_count_fp,
    order_id: o.order_id,
    filledContracts: directionalOrderFilledCount(order, requestedContracts),
  };
}

export interface ExecutionResult {
  trade: TradeRecord | null;
  position: OpenPosition | null;
  alerts: Alert[];
  shouldPause: boolean;
}

export async function executeTrade(
  signal: Signal,
  riskManager: RiskManager,
  /** Persisted `scanCount` at cycle start; stored on new positions for top-up timing. */
  scanCountAtCycleStart?: number,
  riskCfgOverride?: {
    maxPositionSize: number;
    maxOpenPositions: number;
    dailyLossLimit: number;
    totalCapitalLimit: number;
  },
  /** Cycle-cached AI prior trades (avoids per-signal Firestore round-trip). */
  aiPriorTradesOverride?: TradeRecord[],
): Promise<ExecutionResult> {
  const side = (signal as { side?: TradeSide }).side;
  if (side !== "yes" && side !== "no") {
    const alerts: Alert[] = [
      {
        id: uuidv4(),
        severity: "warning",
        message: `Expected directional signal (yes/no) for ${signal.ticker}`,
        timestamp: new Date().toISOString(),
      },
    ];
    return { trade: null, position: null, alerts, shouldPause: false };
  }
  return executeDirectional(
    signal,
    riskManager,
    side,
    scanCountAtCycleStart,
    riskCfgOverride,
    aiPriorTradesOverride,
  );
}

async function executeDirectional(
  signal: Signal,
  riskManager: RiskManager,
  side: "yes" | "no",
  scanCountAtCycleStart?: number,
  riskCfgOverride?: {
    maxPositionSize: number;
    maxOpenPositions: number;
    dailyLossLimit: number;
    totalCapitalLimit: number;
  },
  aiPriorTradesOverride?: TradeRecord[],
): Promise<ExecutionResult> {
  const alerts: Alert[] = [];
  const positions = riskManager.getPositions();
  const existingPos = positions.find((p) => p.ticker === signal.ticker);
  if (existingPos && !signal.isTopUp) {
    return { trade: null, position: null, alerts, shouldPause: false };
  }

  const rc = riskCfgOverride ?? config.risk;
  const posSize = signal.suggestedPositionSize ?? rc.maxPositionSize;
  const buyPrice = side === "yes" ? signal.impliedYesAsk : signal.impliedNoAsk;
  const fee = side === "yes" ? signal.takerFeeYes : signal.takerFeeNo;
  const restingDepth = side === "yes" ? signal.yesDepth : signal.noDepth;
  let contracts = Math.floor(posSize / buyPrice);
  if (restingDepth > 0 && contracts > restingDepth) {
    log.info("Capping contracts to resting depth", { ticker: signal.ticker, wanted: contracts, depth: restingDepth });
    contracts = Math.floor(restingDepth);
  }
  if (contracts <= 0) {
    log.warn("Contract count is 0 after sizing — skipping", { ticker: signal.ticker, posSize, buyPrice });
    return { trade: null, position: null, alerts, shouldPause: false };
  }
  let totalCost = contracts * buyPrice + contracts * fee;
  const estimatedPnl = totalCost * (signal.edgePct / 100);
  if (estimatedPnl < MIN_ESTIMATED_PNL_DOLLARS) {
    const now = new Date().toISOString();
    log.info("Skipping trade due to low estimated P&L", {
      ticker: signal.ticker,
      side,
      contracts,
      totalCost,
      edgePct: signal.edgePct,
      estimatedPnl,
      minEstimatedPnl: MIN_ESTIMATED_PNL_DOLLARS,
    });
    alerts.push({
      id: uuidv4(),
      severity: "info",
      message: `Skipped ${formatTickerShort(signal.ticker)} (${side.toUpperCase()}) — estimated P&L ${estimatedPnl.toFixed(2)} is below $${MIN_ESTIMATED_PNL_DOLLARS.toFixed(2)}`,
      timestamp: now,
    });
    return { trade: null, position: null, alerts, shouldPause: false };
  }

  const riskCheck = riskManager.canTrade(totalCost, {
    ticker: signal.ticker,
    riskCfg: rc,
  });
  if (!riskCheck.allowed) {
    alerts.push({
      id: uuidv4(),
      severity: "warning",
      message: `Risk check failed for ${signal.ticker}: ${riskCheck.reason}`,
      timestamp: new Date().toISOString(),
    });
    return { trade: null, position: null, alerts, shouldPause: false };
  }

  const nowIso = new Date().toISOString();
  // Prefer the cycle-level cache populated by the engine so each signal
  // doesn't re-query Firestore for the same trade tail. Fall back to a fresh
  // load when called outside a cycle (e.g. CLI / one-off invocations).
  const aiPriorTrades =
    aiPriorTradesOverride ??
    (await loadTradeTailForAiSequence(
      Math.max(0, config.aiModel.sequenceLength - 1),
    ));
  const aiPrediction = await predictTradeOutcome({
    signal,
    recentTrades: aiPriorTrades,
    totalCost,
    contracts,
    createdAtIso: nowIso,
  });
  const aiDecisionInRange =
    aiPrediction !== null &&
    aiPrediction.aiPredWinProb >= config.aiModel.confidenceLowerBound &&
    aiPrediction.aiPredWinProb <= config.aiModel.confidenceUpperBound;
  const aiGateBlocksEntries = config.aiModel.blockInBandLosses;
  const aiDecisionUsed =
    aiGateBlocksEntries && aiPrediction !== null && aiDecisionInRange;
  const aiShadowWouldBlock =
    aiPrediction !== null &&
    aiShadowWouldBlockEntry({
      shadowGateLoggingEnabled: config.aiModel.shadowGateLoggingEnabled,
      blockInBandLosses: aiGateBlocksEntries,
      predictionPresent: true,
      p: aiPrediction.aiPredWinProb,
      lowerBound: config.aiModel.confidenceLowerBound,
      upperBound: config.aiModel.confidenceUpperBound,
      confidenceThreshold: config.aiModel.confidenceThreshold,
    });

  if (!aiPrediction) {
    const needPrior = Math.max(0, config.aiModel.sequenceLength - 1);
    log.warn("AI prediction unavailable for trade entry", {
      ticker: signal.ticker,
      side,
      priorTradesLoaded: aiPriorTrades.length,
      priorTradesNeededForSequence: needPrior,
      shortTradeHistory: needPrior > 0 && aiPriorTrades.length < needPrior,
      aiBlockInBandLosses: aiGateBlocksEntries,
    });
  }

  if (aiGateBlocksEntries) {
    if (
      aiPrediction &&
      aiDecisionInRange &&
      aiPrediction.aiPredLabel !== "win"
    ) {
      const probPct = (aiPrediction.aiPredWinProb * 100).toFixed(1);
      const verdict =
        aiPrediction.aiPredWinProb <= config.aiModel.confidenceLowerBound
          ? "LOSS"
          : "UNCERTAIN";
      log.info("AI decision gate rejected entry", {
        ticker: signal.ticker,
        side,
        aiPredWinProb: aiPrediction.aiPredWinProb,
        aiPredConfidence: aiPrediction.aiPredConfidence,
        modelVersion: aiPrediction.aiModelVersion,
      });
      alerts.push({
        id: uuidv4(),
        severity: "info",
        message: `AI gate skipped ${formatTickerShort(signal.ticker)} (${side.toUpperCase()}) — predicted ${verdict} (${probPct}% win prob)`,
        timestamp: nowIso,
      });
      return { trade: null, position: null, alerts, shouldPause: false };
    }
  }

  const winMult = clampAiDecisionMultiplier(config.aiModel.aiDecisionMultiplier);
  const lossMult = clampAiDecisionMultiplier(
    config.aiModel.aiLossDecisionMultiplier,
  );
  let aiSizeMult = 1;
  let aiSizeMultKind: "win" | "loss" | null = null;
  if (aiPrediction && aiDecisionInRange) {
    if (
      aiPrediction.aiPredLabel === "win" &&
      Math.abs(winMult - 1) > 1e-6
    ) {
      aiSizeMult = winMult;
      aiSizeMultKind = "win";
    } else if (
      aiPrediction.aiPredLabel === "loss" &&
      Math.abs(lossMult - 1) > 1e-6
    ) {
      aiSizeMult = lossMult;
      aiSizeMultKind = "loss";
    }
  }
  let aiDecisionMultiplierApplied = false;
  let aiLossDecisionMultiplierApplied = false;
  if (aiSizeMultKind !== null) {
    const maxContractsByRisk = Math.max(1, Math.floor(rc.maxPositionSize / buyPrice));
    let scaled = Math.max(1, Math.floor(contracts * aiSizeMult));
    scaled = Math.min(scaled, maxContractsByRisk);
    if (restingDepth > 0) {
      scaled = Math.min(scaled, Math.floor(restingDepth));
    }
    if (scaled !== contracts) {
      const scaledCost = scaled * buyPrice + scaled * fee;
      const scaledEstimated = scaledCost * (signal.edgePct / 100);
      const increasesSize = aiSizeMult > 1;
      if (scaledEstimated < MIN_ESTIMATED_PNL_DOLLARS) {
        if (!increasesSize) {
          alerts.push({
            id: uuidv4(),
            severity: "info",
            message: `Skipped ${formatTickerShort(signal.ticker)} (${side.toUpperCase()}) — AI ${aiSizeMultKind} size multiplier ${aiSizeMult.toFixed(2)}× yields estimated P&L below $${MIN_ESTIMATED_PNL_DOLLARS}`,
            timestamp: nowIso,
          });
          return { trade: null, position: null, alerts, shouldPause: false };
        }
        log.info("AI decision multiplier skipped (scaled below min P&L)", {
          ticker: signal.ticker,
          kind: aiSizeMultKind,
          baseContracts: contracts,
          scaled,
          mult: aiSizeMult,
        });
      } else {
        const scaledRisk = riskManager.canTrade(scaledCost, {
          ticker: signal.ticker,
          riskCfg: rc,
        });
        if (!scaledRisk.allowed) {
          if (!increasesSize) {
            alerts.push({
              id: uuidv4(),
              severity: "warning",
              message: `Risk check failed for ${signal.ticker} after AI ${aiSizeMultKind} multiplier: ${scaledRisk.reason}`,
              timestamp: new Date().toISOString(),
            });
            return { trade: null, position: null, alerts, shouldPause: false };
          }
          log.info("AI decision multiplier skipped (scaled failed risk)", {
            ticker: signal.ticker,
            kind: aiSizeMultKind,
            reason: scaledRisk.reason,
            baseContracts: contracts,
            scaled,
            mult: aiSizeMult,
          });
        } else {
          log.info("Applied AI decision multiplier", {
            ticker: signal.ticker,
            kind: aiSizeMultKind,
            baseContracts: contracts,
            contracts: scaled,
            mult: aiSizeMult,
          });
          contracts = scaled;
          totalCost = scaledCost;
          if (aiSizeMultKind === "win") {
            aiDecisionMultiplierApplied = true;
          } else {
            aiLossDecisionMultiplierApplied = true;
          }
        }
      }
    }
  }

  const clientId = uuidv4();

  if (config.paperTrade) {
    return executeDirectionalPaper(
      signal,
      riskManager,
      side,
      contracts,
      buyPrice,
      fee,
      totalCost,
      clientId,
      aiPrediction,
      aiDecisionUsed,
      aiDecisionMultiplierApplied,
      aiLossDecisionMultiplierApplied,
      aiShadowWouldBlock,
      nowIso,
      alerts,
      existingPos,
      scanCountAtCycleStart,
    );
  }
  return executeDirectionalLive(
    signal,
    riskManager,
    side,
    contracts,
    buyPrice,
    fee,
    totalCost,
    clientId,
    aiPrediction,
    aiDecisionUsed,
    aiDecisionMultiplierApplied,
    aiLossDecisionMultiplierApplied,
    aiShadowWouldBlock,
    nowIso,
    alerts,
    existingPos,
    scanCountAtCycleStart,
  );
}

async function executeDirectionalPaper(
  signal: Signal,
  riskManager: RiskManager,
  side: "yes" | "no",
  contracts: number,
  buyPrice: number,
  fee: number,
  totalCost: number,
  clientId: string,
  aiPrediction: TradeAiPrediction | null,
  aiDecisionUsed: boolean,
  aiDecisionMultiplierApplied: boolean,
  aiLossDecisionMultiplierApplied: boolean,
  aiShadowWouldBlock: boolean,
  nowIso: string,
  alerts: Alert[],
  existingPos?: OpenPosition,
  scanCountAtCycleStart?: number,
): Promise<ExecutionResult> {
  const orderId = `paper-${uuidv4()}`;
  const totalFees = contracts * fee;
  const now = nowIso;
  const isTopUp = !!existingPos;

  const trade: TradeRecord = {
    id: uuidv4(),
    ticker: signal.ticker,
    title: signal.title,
    strategy: signal.strategy,
    entryReason: isTopUp ? `top-up: ${signal.entryReason ?? ""}` : signal.entryReason,
    yesOrderId: side === "yes" ? orderId : "",
    noOrderId: side === "no" ? orderId : "",
    yesPrice: side === "yes" ? buyPrice : 0,
    noPrice: side === "no" ? buyPrice : 0,
    yesContracts: side === "yes" ? contracts : 0,
    noContracts: side === "no" ? contracts : 0,
    totalCost,
    totalFees,
    edgePct: signal.edgePct,
    status: "open",
    pnl: null,
    settledAt: null,
    marketCloseAt: signal.marketCloseAt ?? null,
    createdAt: now,
    paperTrade: true,
    combinedSpreadAtEntry: signal.combinedSpreadAtEntry,
    directionalSpreadAtEntry: signal.directionalSpreadAtEntry,
    entryTrendDisplacement: signal.entryTrendDisplacement,
    entryTrendVolatility: signal.entryTrendVolatility,
    entrySpotVsStrikePct: signal.entrySpotVsStrikePct,
    entryRsi: signal.entryRsi,
    entrySpotMomentumPct: signal.entrySpotMomentumPct,
    entryVolumeTrend: signal.entryVolumeTrend,
    entryAtrPct: signal.entryAtrPct,
    entryEmaCrossAligned: signal.entryEmaCrossAligned,
    yesDepthAtEntry: signal.yesDepth,
    noDepthAtEntry: signal.noDepth,
    volumeAtEntry: signal.volume,
    sizingStrength: signal.sizingStrength,
    entryTrendUpStrength: signal.entryTrendUpStrength,
    entryTrendDownStrength: signal.entryTrendDownStrength,
    aiDecisionUsed,
    aiDecisionMultiplierApplied,
    aiLossDecisionMultiplierApplied,
    ...(aiShadowWouldBlock ? { aiShadowWouldBlock: true } : {}),
    ...(aiPrediction ?? {}),
  };

  let position: OpenPosition;
  if (existingPos) {
    position = {
      ...existingPos,
      yesContracts: existingPos.yesContracts + (side === "yes" ? contracts : 0),
      noContracts: existingPos.noContracts + (side === "no" ? contracts : 0),
      totalCost: existingPos.totalCost + totalCost,
      topUpCount: (existingPos.topUpCount ?? 0) + 1,
      lastEntryAt: now,
    };
  } else {
    position = {
      ticker: signal.ticker,
      title: signal.title,
      yesOrderId: side === "yes" ? orderId : "",
      noOrderId: side === "no" ? orderId : "",
      yesClientOrderId: side === "yes" ? clientId : "",
      noClientOrderId: side === "no" ? clientId : "",
      yesPrice: side === "yes" ? buyPrice : 0,
      noPrice: side === "no" ? buyPrice : 0,
      yesContracts: side === "yes" ? contracts : 0,
      noContracts: side === "no" ? contracts : 0,
      totalCost,
      openedAt: now,
      lastEntryAt: now,
      ...(scanCountAtCycleStart !== undefined
        ? { openedAtScanCount: scanCountAtCycleStart }
        : {}),
    };
  }

  await saveTrade(trade);
  await savePosition(position);
  if (!existingPos) riskManager.addPosition(position);
  else {
    riskManager.removePosition(position.ticker);
    riskManager.addPosition(position);
  }
  riskManager.recordTrade(totalCost);

  const label = isTopUp ? "[PAPER] Top-up" : "[PAPER] Directional";
  log.info(`${label} ${side.toUpperCase()} trade simulated`, {
    ticker: signal.ticker,
    contracts,
    totalCost: totalCost.toFixed(2),
    isTopUp,
  });

  const maxWinPnl = contracts * 1.0 - totalCost;
  alerts.push({
    id: uuidv4(),
    severity: "success",
    message: `${isTopUp ? "Top-up: " : ""}${formatTickerShort(signal.ticker)} — ${contracts} ${side.toUpperCase()} @ $${buyPrice.toFixed(2)} [${signal.entryReason ?? `Directional ${side.toUpperCase()} entry`}] — max win P&L $${maxWinPnl.toFixed(2)}`,
    timestamp: new Date().toISOString(),
  });

  return { trade, position, alerts, shouldPause: false };
}

async function executeDirectionalLive(
  signal: Signal,
  riskManager: RiskManager,
  side: "yes" | "no",
  contracts: number,
  buyPrice: number,
  _fee: number,
  totalCost: number,
  clientId: string,
  aiPrediction: TradeAiPrediction | null,
  aiDecisionUsed: boolean,
  aiDecisionMultiplierApplied: boolean,
  aiLossDecisionMultiplierApplied: boolean,
  aiShadowWouldBlock: boolean,
  nowIso: string,
  alerts: Alert[],
  existingPos?: OpenPosition,
  scanCountAtCycleStart?: number,
): Promise<ExecutionResult> {
  const isTopUp = !!existingPos;
  const priceCents = priceDollarsToKalshiCents(buyPrice);
  const priceErr =
    side === "yes"
      ? kalshiSidePriceCentsError(priceCents, "yes_price")
      : kalshiSidePriceCentsError(priceCents, "no_price");
  if (priceErr) {
    log.warn("Skipping directional order — invalid Kalshi price cents", {
      ticker: signal.ticker,
      side,
      buyPrice,
      priceCents,
      reason: priceErr,
    });
    alerts.push({
      id: uuidv4(),
      severity: "warning",
      message: `Order skipped for ${signal.ticker}: ${priceErr}`,
      timestamp: new Date().toISOString(),
    });
    return { trade: null, position: null, alerts, shouldPause: false };
  }

  try {
    const balanceRes = await getPortfolioApi().getBalance();
    const availableCents = balanceRes.data.balance;
    const costCents = Math.round(totalCost * 100);
    if (availableCents < costCents) {
      const availDollars = (availableCents / 100).toFixed(2);
      log.warn("Insufficient Kalshi balance", { ticker: signal.ticker, available: availDollars, needed: totalCost.toFixed(2) });
      alerts.push({
        id: uuidv4(),
        severity: "warning",
        message: `Insufficient Kalshi balance ($${availDollars}) for ${signal.ticker} ($${totalCost.toFixed(2)})`,
        timestamp: new Date().toISOString(),
      });
      return { trade: null, position: null, alerts, shouldPause: false };
    }

    const minFilled = iocMinFilledRequired(contracts);

    const placeOrder = async () => {
      const res = await getOrdersApi().createOrder({
        ticker: signal.ticker,
        side: side as "yes" | "no",
        action: "buy" as const,
        count: Math.floor(contracts),
        client_order_id: uuidv4(),
        time_in_force: "immediate_or_cancel" as const,
        ...(side === "yes" ? { yes_price: priceCents } : { no_price: priceCents }),
      });
      return res.data.order;
    };

    let order: Awaited<ReturnType<typeof placeOrder>>;
    try {
      order = await retry(placeOrder, {
        maxAttempts: IOC_ORDER_MAX_ATTEMPTS,
        baseDelayMs: 500,
        label: `IOC ${signal.ticker}`,
        shouldAccept: (result) => {
          const o = result as typeof order;
          const filled = o.fill_count_fp
            ? Math.floor(parseFloat(o.fill_count_fp))
            : (o.status === "executed" ? contracts : 0);
          return filled >= minFilled;
        },
      });
    } catch (retryErr) {
      let detail: string;
      if (retryErr instanceof RetryPredicateRejectedError) {
        const fields = orderResponseLogFields(retryErr.lastResult, contracts);
        const filled = directionalOrderFilledCount(retryErr.lastResult, contracts);
        const st = fields.orderStatus ?? "?";
        detail = `IOC only filled ${filled} contracts (need ≥${minFilled}); last status=${st}. Thin book or price moved — not an HTTP error.`;
        log.warn("Order failed after retries (IOC below min fill)", {
          ticker: signal.ticker,
          side,
          contracts,
          priceCents,
          reason: "ioc_below_min_fill",
          detail,
          minFilledRequired: minFilled,
          signalYesDepth: signal.yesDepth,
          signalNoDepth: signal.noDepth,
          ...fields,
        });
      } else {
        detail = formatApiError(retryErr);
        log.warn("Order failed after retries", {
          ticker: signal.ticker,
          side,
          contracts,
          priceCents,
          detail,
          ...apiErrorLogFields(retryErr),
        });
      }
      alerts.push({
        id: uuidv4(),
        severity: "warning",
        message: `Order failed for ${formatTickerShortPadded(signal.ticker)} after ${IOC_ORDER_MAX_ATTEMPTS} attempts (${side} ${contracts}x @ ${priceCents}¢): ${detail}`,
        timestamp: new Date().toISOString(),
      });
      return { trade: null, position: null, alerts, shouldPause: false };
    }

    const filledCount = order.fill_count_fp
      ? Math.floor(parseFloat(order.fill_count_fp))
      : (order.status === "executed" ? contracts : 0);

    const actualContracts = filledCount;
    const totalFees = parseKalshiOrderDollars(order.taker_fees_dollars);
    const actualCost = order.taker_fill_cost_dollars
      ? parseKalshiOrderDollars(order.taker_fill_cost_dollars) + totalFees
      : actualContracts * buyPrice + totalFees;

    log.info("IOC order filled", {
      ticker: signal.ticker, requested: contracts, filled: actualContracts,
      cost: actualCost.toFixed(2), fees: totalFees.toFixed(2),
    });

    const now = nowIso;

    const trade: TradeRecord = {
      id: uuidv4(),
      ticker: signal.ticker,
      title: signal.title,
      strategy: signal.strategy,
      entryReason: isTopUp ? `top-up: ${signal.entryReason ?? ""}` : signal.entryReason,
      yesOrderId: side === "yes" ? order.order_id : "",
      noOrderId: side === "no" ? order.order_id : "",
      yesPrice: side === "yes" ? buyPrice : 0,
      noPrice: side === "no" ? buyPrice : 0,
      yesContracts: side === "yes" ? actualContracts : 0,
      noContracts: side === "no" ? actualContracts : 0,
      totalCost: actualCost,
      totalFees,
      edgePct: signal.edgePct,
      status: "open",
      pnl: null,
      settledAt: null,
      marketCloseAt: signal.marketCloseAt ?? null,
      createdAt: now,
      paperTrade: false,
      combinedSpreadAtEntry: signal.combinedSpreadAtEntry,
      directionalSpreadAtEntry: signal.directionalSpreadAtEntry,
      entryTrendDisplacement: signal.entryTrendDisplacement,
      entryTrendVolatility: signal.entryTrendVolatility,
      entrySpotVsStrikePct: signal.entrySpotVsStrikePct,
      entryRsi: signal.entryRsi,
      entrySpotMomentumPct: signal.entrySpotMomentumPct,
      entryVolumeTrend: signal.entryVolumeTrend,
      entryAtrPct: signal.entryAtrPct,
      entryEmaCrossAligned: signal.entryEmaCrossAligned,
      yesDepthAtEntry: signal.yesDepth,
      noDepthAtEntry: signal.noDepth,
      volumeAtEntry: signal.volume,
      sizingStrength: signal.sizingStrength,
      entryTrendUpStrength: signal.entryTrendUpStrength,
      entryTrendDownStrength: signal.entryTrendDownStrength,
      aiDecisionUsed,
      aiDecisionMultiplierApplied,
      aiLossDecisionMultiplierApplied,
      ...(aiShadowWouldBlock ? { aiShadowWouldBlock: true } : {}),
      ...(aiPrediction ?? {}),
    };

    let position: OpenPosition;
    if (existingPos) {
      position = {
        ...existingPos,
        yesContracts: existingPos.yesContracts + (side === "yes" ? actualContracts : 0),
        noContracts: existingPos.noContracts + (side === "no" ? actualContracts : 0),
        totalCost: existingPos.totalCost + actualCost,
        topUpCount: (existingPos.topUpCount ?? 0) + 1,
        lastEntryAt: now,
      };
    } else {
      position = {
        ticker: signal.ticker,
        title: signal.title,
        yesOrderId: side === "yes" ? order.order_id : "",
        noOrderId: side === "no" ? order.order_id : "",
        yesClientOrderId: side === "yes" ? clientId : "",
        noClientOrderId: side === "no" ? clientId : "",
        yesPrice: side === "yes" ? buyPrice : 0,
        noPrice: side === "no" ? buyPrice : 0,
        yesContracts: side === "yes" ? actualContracts : 0,
        noContracts: side === "no" ? actualContracts : 0,
        totalCost: actualCost,
        openedAt: now,
        lastEntryAt: now,
        ...(scanCountAtCycleStart !== undefined
          ? { openedAtScanCount: scanCountAtCycleStart }
          : {}),
      };
    }

    await saveTrade(trade);
    await savePosition(position);
    if (!existingPos) riskManager.addPosition(position);
    else {
      riskManager.removePosition(position.ticker);
      riskManager.addPosition(position);
    }
    riskManager.recordTrade(actualCost);

    const maxWinPnl = actualContracts * 1.0 - actualCost;
    alerts.push({
      id: uuidv4(),
      severity: "success",
      message: `${isTopUp ? "Top-up: " : ""}${formatTickerShort(signal.ticker)} — ${actualContracts} ${side.toUpperCase()} @ $${buyPrice.toFixed(2)} [${signal.entryReason ?? `Directional ${side.toUpperCase()} entry`}] — max win P&L $${maxWinPnl.toFixed(2)}`,
      timestamp: new Date().toISOString(),
    });

    return { trade, position, alerts, shouldPause: false };
  } catch (err) {
    const detail = formatApiError(err);
    log.error("Directional order failed", {
      ticker: signal.ticker,
      side,
      contracts,
      priceCents,
      buyPrice,
      detail,
      ...apiErrorLogFields(err),
    });
    alerts.push({
      id: uuidv4(),
      severity: "warning",
      message: `Directional order failed for ${signal.ticker} (${side} ${contracts}x @ ${priceCents}¢): ${detail}`,
      timestamp: new Date().toISOString(),
    });
    return { trade: null, position: null, alerts, shouldPause: false };
  }
}

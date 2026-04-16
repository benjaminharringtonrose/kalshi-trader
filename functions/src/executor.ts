import { v4 as uuidv4 } from "uuid";
import { getOrdersApi, getPortfolioApi } from "./kalshi-client";
import { config } from "./config";
import type { RiskManager } from "./risk";
import type { Signal, TradeRecord, OpenPosition, Alert, TradeSide } from "./types";
import { savePosition, saveTrade } from "./firestore-persistence";
import { recordActivity, riskContext, signalContext } from "./activity-log";
import { createLogger } from "./logger";
import { retry, RetryPredicateRejectedError } from "./retry";
import { apiErrorLogFields, formatApiError } from "./kalshi-api-error";
import { formatTickerShort, formatTickerShortPadded } from "./ticker-display";
import {
  kalshiSidePriceCentsError,
  parseKalshiOrderDollars,
  priceDollarsToKalshiCents,
} from "./kalshi-order-params";

const log = createLogger("executor");

/** IOC directional buys: accept only if at least this many contracts fill (else retry). Capped by requested size. */
const IOC_MIN_FILLED_CONTRACTS = 5;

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
): Promise<ExecutionResult> {
  const tradeMode = (signal as { tradeMode?: string }).tradeMode ?? "arb";
  const side = (signal as { side?: TradeSide }).side ?? "both";

  if (tradeMode === "directional" && side !== "both") {
    return executeDirectional(
      signal,
      riskManager,
      side,
      scanCountAtCycleStart,
      riskCfgOverride,
    );
  }
  return executeArb(signal, riskManager, scanCountAtCycleStart, riskCfgOverride);
}

async function executeArb(
  signal: Signal,
  riskManager: RiskManager,
  scanCountAtCycleStart?: number,
  riskCfgOverride?: {
    maxPositionSize: number;
    maxOpenPositions: number;
    dailyLossLimit: number;
    totalCapitalLimit: number;
  },
): Promise<ExecutionResult> {
  const alerts: Alert[] = [];
  const rc = riskCfgOverride ?? config.risk;
  const posSize = rc.maxPositionSize;

  let yesContracts = Math.floor(posSize / signal.impliedYesAsk);
  let noContracts = Math.floor(posSize / signal.impliedNoAsk);
  if (signal.yesDepth > 0 && yesContracts > signal.yesDepth) {
    yesContracts = Math.floor(signal.yesDepth);
  }
  if (signal.noDepth > 0 && noContracts > signal.noDepth) {
    noContracts = Math.floor(signal.noDepth);
  }
  const totalCost =
    yesContracts * signal.impliedYesAsk +
    noContracts * signal.impliedNoAsk +
    yesContracts * signal.takerFeeYes +
    noContracts * signal.takerFeeNo;

  const riskCheck = riskManager.canTrade(totalCost, {
    dualLegArb: true,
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

  const yesClientId = uuidv4();
  const noClientId = uuidv4();

  if (config.paperTrade) {
    return executePaper(
      signal,
      riskManager,
      yesContracts,
      noContracts,
      totalCost,
      yesClientId,
      noClientId,
      alerts,
      scanCountAtCycleStart,
    );
  }

  return executeLive(
    signal,
    riskManager,
    yesContracts,
    noContracts,
    totalCost,
    yesClientId,
    noClientId,
    alerts,
    scanCountAtCycleStart,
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
  const totalCost = contracts * buyPrice + contracts * fee;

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
  alerts: Alert[],
  existingPos?: OpenPosition,
  scanCountAtCycleStart?: number,
): Promise<ExecutionResult> {
  const orderId = `paper-${uuidv4()}`;
  const totalFees = contracts * fee;
  const now = new Date().toISOString();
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
  await riskManager.recordTrade(totalCost);

  await recordActivity({
    kind: "entry",
    ticker: signal.ticker,
    title: signal.title,
    tradeId: trade.id,
    strategy: signal.strategy,
    reason: isTopUp ? `Top-up ${side.toUpperCase()} entry` : signal.entryReason ?? `Directional ${side.toUpperCase()} entry`,
    side,
    contracts,
    price: buyPrice,
    totalCost,
    totalFees,
    edgePct: signal.edgePct,
    marketCloseAt: signal.marketCloseAt ?? null,
    context: {
      ...signalContext(signal),
      ...riskContext(riskManager),
      feePerContract: fee,
      mode: "paper",
      isTopUp,
      topUpCount: position.topUpCount ?? 0,
    },
  });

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
        maxAttempts: 3,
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
        message: `Order failed for ${formatTickerShortPadded(signal.ticker)} after 3 attempts (${side} ${contracts}x @ ${priceCents}¢): ${detail}`,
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

    const now = new Date().toISOString();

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
    await riskManager.recordTrade(actualCost);

    const entryLabel = isTopUp ? `Top-up ${side.toUpperCase()} entry` : `Directional ${side.toUpperCase()} entry`;
    await recordActivity({
      kind: "entry",
      ticker: signal.ticker,
      title: signal.title,
      tradeId: trade.id,
      strategy: signal.strategy,
      reason: isTopUp ? entryLabel : signal.entryReason ?? entryLabel,
      side,
      contracts: actualContracts,
      price: buyPrice,
      totalCost: actualCost,
      totalFees,
      edgePct: signal.edgePct,
      marketCloseAt: signal.marketCloseAt ?? null,
      context: {
        ...signalContext(signal),
        ...riskContext(riskManager),
        feePerContract: totalFees / actualContracts,
        mode: "live",
        orderId: side === "yes" ? trade.yesOrderId : trade.noOrderId,
        isTopUp,
        topUpCount: position.topUpCount ?? 0,
      },
    });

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

async function executePaper(
  signal: Signal,
  riskManager: RiskManager,
  yesContracts: number,
  noContracts: number,
  totalCost: number,
  yesClientId: string,
  noClientId: string,
  alerts: Alert[],
  scanCountAtCycleStart?: number,
): Promise<ExecutionResult> {
  const totalFees = yesContracts * signal.takerFeeYes + noContracts * signal.takerFeeNo;
  const yesOrderId = `paper-${uuidv4()}`;
  const noOrderId = `paper-${uuidv4()}`;

  const trade: TradeRecord = {
    id: uuidv4(),
    ticker: signal.ticker,
    title: signal.title,
    strategy: signal.strategy,
    yesOrderId,
    noOrderId,
    yesPrice: signal.impliedYesAsk,
    noPrice: signal.impliedNoAsk,
    yesContracts,
    noContracts,
    totalCost,
    totalFees,
    edgePct: signal.edgePct,
    status: "open",
    pnl: null,
    settledAt: null,
    marketCloseAt: signal.marketCloseAt ?? null,
    createdAt: new Date().toISOString(),
    paperTrade: true,
  };

  const position: OpenPosition = {
    ticker: signal.ticker,
    title: signal.title,
    yesOrderId,
    noOrderId,
    yesClientOrderId: yesClientId,
    noClientOrderId: noClientId,
    yesPrice: signal.impliedYesAsk,
    noPrice: signal.impliedNoAsk,
    yesContracts,
    noContracts,
    totalCost,
    openedAt: new Date().toISOString(),
    ...(scanCountAtCycleStart !== undefined
      ? { openedAtScanCount: scanCountAtCycleStart }
      : {}),
  };

  await saveTrade(trade);
  await savePosition(position);
  riskManager.addPosition(position);
  await riskManager.recordTrade(totalCost);

  await recordActivity({
    kind: "arb_entry",
    ticker: signal.ticker,
    title: signal.title,
    tradeId: trade.id,
    strategy: signal.strategy,
    reason: signal.entryReason ?? "Arb dual-leg entry",
    side: "both",
    yesContracts,
    noContracts,
    yesPrice: signal.impliedYesAsk,
    noPrice: signal.impliedNoAsk,
    totalCost,
    totalFees,
    edgePct: signal.edgePct,
    marketCloseAt: signal.marketCloseAt ?? null,
    context: {
      ...signalContext(signal),
      ...riskContext(riskManager),
      mode: "paper",
    },
  });

  alerts.push({
    id: uuidv4(),
    severity: "success",
    message: `[PAPER] ${signal.strategy ?? "arb"}: ${signal.ticker} — ${yesContracts} YES @ $${signal.impliedYesAsk.toFixed(2)} + ${noContracts} NO @ $${signal.impliedNoAsk.toFixed(2)}`,
    timestamp: new Date().toISOString(),
  });

  return { trade, position, alerts, shouldPause: false };
}

async function executeLive(
  signal: Signal,
  riskManager: RiskManager,
  yesContracts: number,
  noContracts: number,
  totalCost: number,
  yesClientId: string,
  noClientId: string,
  alerts: Alert[],
  scanCountAtCycleStart?: number,
): Promise<ExecutionResult> {
  const yesPriceCents = priceDollarsToKalshiCents(signal.impliedYesAsk);
  const noPriceCents = priceDollarsToKalshiCents(signal.impliedNoAsk);
  const yesPriceErr = kalshiSidePriceCentsError(yesPriceCents, "yes_price");
  const noPriceErr = kalshiSidePriceCentsError(noPriceCents, "no_price");
  if (yesPriceErr || noPriceErr) {
    const reason = [yesPriceErr, noPriceErr].filter(Boolean).join("; ");
    log.warn("Skipping arb — invalid Kalshi price cents", {
      ticker: signal.ticker,
      yesPriceCents,
      noPriceCents,
      impliedYesAsk: signal.impliedYesAsk,
      impliedNoAsk: signal.impliedNoAsk,
      reason,
    });
    alerts.push({
      id: uuidv4(),
      severity: "warning",
      message: `Arb skipped for ${signal.ticker}: ${reason}`,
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
      log.warn("Insufficient Kalshi balance for arb", { ticker: signal.ticker, available: availDollars, needed: totalCost.toFixed(2) });
      alerts.push({
        id: uuidv4(),
        severity: "warning",
        message: `Insufficient Kalshi balance ($${availDollars}) for ${signal.ticker} ($${totalCost.toFixed(2)})`,
        timestamp: new Date().toISOString(),
      });
      return { trade: null, position: null, alerts, shouldPause: false };
    }
  } catch (err) {
    log.warn("Balance check failed — proceeding with order", {
      detail: formatApiError(err),
      ...apiErrorLogFields(err),
    });
  }

  const [yesResult, noResult] = await Promise.allSettled([
    getOrdersApi().createOrder({
      ticker: signal.ticker,
      side: "yes",
      action: "buy",
      count: Math.floor(yesContracts),
      yes_price: yesPriceCents,
      client_order_id: yesClientId,
      time_in_force: "fill_or_kill",
    }),
    getOrdersApi().createOrder({
      ticker: signal.ticker,
      side: "no",
      action: "buy",
      count: Math.floor(noContracts),
      no_price: noPriceCents,
      client_order_id: noClientId,
      time_in_force: "fill_or_kill",
    }),
  ]);

  const yesOk = yesResult.status === "fulfilled" && yesResult.value.data.order.status === "executed";
  const noOk = noResult.status === "fulfilled" && noResult.value.data.order.status === "executed";

  if (yesOk && noOk) {
    const yesOrder = yesResult.value.data.order;
    const noOrder = noResult.value.data.order;

    const trade: TradeRecord = {
      id: uuidv4(),
      ticker: signal.ticker,
      title: signal.title,
      strategy: signal.strategy,
      yesOrderId: yesOrder.order_id,
      noOrderId: noOrder.order_id,
      yesPrice: signal.impliedYesAsk,
      noPrice: signal.impliedNoAsk,
      yesContracts,
      noContracts,
      totalCost,
      totalFees:
        parseKalshiOrderDollars(yesOrder.taker_fees_dollars) +
        parseKalshiOrderDollars(noOrder.taker_fees_dollars),
      edgePct: signal.edgePct,
      status: "open",
      pnl: null,
      settledAt: null,
      marketCloseAt: signal.marketCloseAt ?? null,
      createdAt: new Date().toISOString(),
      paperTrade: false,
    };

    const position: OpenPosition = {
      ticker: signal.ticker,
      title: signal.title,
      yesOrderId: yesOrder.order_id,
      noOrderId: noOrder.order_id,
      yesClientOrderId: yesClientId,
      noClientOrderId: noClientId,
      yesPrice: signal.impliedYesAsk,
      noPrice: signal.impliedNoAsk,
      yesContracts,
      noContracts,
      totalCost,
      openedAt: new Date().toISOString(),
      ...(scanCountAtCycleStart !== undefined
        ? { openedAtScanCount: scanCountAtCycleStart }
        : {}),
    };

    await saveTrade(trade);
    await savePosition(position);
    riskManager.addPosition(position);
    await riskManager.recordTrade(totalCost);

    await recordActivity({
      kind: "arb_entry",
      ticker: signal.ticker,
      title: signal.title,
      tradeId: trade.id,
      strategy: signal.strategy,
      reason: signal.entryReason ?? "Arb dual-leg entry",
      side: "both",
      yesContracts,
      noContracts,
      yesPrice: signal.impliedYesAsk,
      noPrice: signal.impliedNoAsk,
      totalCost,
      totalFees:
        parseKalshiOrderDollars(yesOrder.taker_fees_dollars) +
        parseKalshiOrderDollars(noOrder.taker_fees_dollars),
      edgePct: signal.edgePct,
      marketCloseAt: signal.marketCloseAt ?? null,
      context: {
        ...signalContext(signal),
        ...riskContext(riskManager),
        mode: "live",
        yesOrderId: yesOrder.order_id,
        noOrderId: noOrder.order_id,
      },
    });

    alerts.push({
      id: uuidv4(),
      severity: "success",
      message: `Trade executed: ${signal.ticker}`,
      timestamp: new Date().toISOString(),
    });

    return { trade, position, alerts, shouldPause: false };
  }

  let shouldPause = false;

  if (yesOk && !noOk) {
    const yesOrderId = yesResult.value.data.order.order_id;
    try {
      await getOrdersApi().cancelOrder(yesOrderId);
    } catch {
      shouldPause = true;
      alerts.push({
        id: uuidv4(),
        severity: "error",
        message: `CRITICAL: Cannot cancel surviving YES order ${yesOrderId}. BOT PAUSED.`,
        timestamp: new Date().toISOString(),
      });
    }
  } else if (noOk && !yesOk) {
    const noOrderId = noResult.value.data.order.order_id;
    try {
      await getOrdersApi().cancelOrder(noOrderId);
    } catch {
      shouldPause = true;
      alerts.push({
        id: uuidv4(),
        severity: "error",
        message: `CRITICAL: Cannot cancel surviving NO order ${noOrderId}. BOT PAUSED.`,
        timestamp: new Date().toISOString(),
      });
    }
  }

  const failedTrade: TradeRecord = {
    id: uuidv4(),
    ticker: signal.ticker,
    title: signal.title,
    strategy: signal.strategy,
    yesOrderId: yesOk ? yesResult.value.data.order.order_id : "",
    noOrderId: noOk ? noResult.value.data.order.order_id : "",
    yesPrice: signal.impliedYesAsk,
    noPrice: signal.impliedNoAsk,
    yesContracts,
    noContracts,
    totalCost: 0,
    totalFees: 0,
    edgePct: signal.edgePct,
    status: shouldPause ? "partial" : "failed",
    pnl: null,
    settledAt: null,
    marketCloseAt: signal.marketCloseAt ?? null,
    createdAt: new Date().toISOString(),
    paperTrade: false,
  };

  await saveTrade(failedTrade);

  await recordActivity({
    kind: "arb_failed",
    ticker: signal.ticker,
    title: signal.title,
    tradeId: failedTrade.id,
    strategy: signal.strategy,
    reason: `Arb incomplete: yes=${yesOk} no=${noOk}${shouldPause ? " (pause)" : ""}`,
    side: "both",
    yesContracts,
    noContracts,
    yesPrice: signal.impliedYesAsk,
    noPrice: signal.impliedNoAsk,
    edgePct: signal.edgePct,
    marketCloseAt: signal.marketCloseAt ?? null,
    context: {
      ...signalContext(signal),
      ...riskContext(riskManager),
      yesOk,
      noOk,
      shouldPause,
    },
  });

  return { trade: failedTrade, position: null, alerts, shouldPause };
}

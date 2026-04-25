import type { RiskManager } from "./risk";
import type { Signal } from "../types";

/** Snapshot of risk/bookkeeping at log time (for post-hoc analysis). */
export function riskContext(risk: RiskManager): Record<string, unknown> {
  const s = risk.getStatus();
  return {
    dailyNetRealizedPnl: s.dailyNetRealizedPnl,
    dailyLossUsed: s.dailyLossUsed,
    dailyLossLimit: s.dailyLossLimit,
    openPositions: s.openPositions,
    maxOpenPositions: s.maxOpenPositions,
    capitalDeployed: s.capitalDeployed,
    totalCapitalLimit: s.totalCapitalLimit,
    paperBalance: s.paperBalance,
  };
}

/** Signal / market microstructure at entry (Kalshi book). */
export function signalContext(signal: Signal): Record<string, unknown> {
  return {
    impliedYesAsk: signal.impliedYesAsk,
    impliedNoAsk: signal.impliedNoAsk,
    bestYesBidPrice: signal.bestYesBidPrice,
    bestNoBidPrice: signal.bestNoBidPrice,
    yesDepth: signal.yesDepth,
    noDepth: signal.noDepth,
    volume: signal.volume,
    suggestedPositionSize: signal.suggestedPositionSize,
    sizingStrength: signal.sizingStrength,
    entryTrendUpStrength: signal.entryTrendUpStrength,
    entryTrendDownStrength: signal.entryTrendDownStrength,
    combinedSpreadAtEntry: signal.combinedSpreadAtEntry,
    detectedAt: signal.detectedAt,
    totalCostPerContract: signal.totalCostPerContract,
  };
}

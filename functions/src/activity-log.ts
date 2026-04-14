import { v4 as uuidv4 } from "uuid";
import { config } from "./config";
import { saveActivityLog } from "./firestore-persistence";
import type { RiskManager } from "./risk";
import type { ActivityLogEntry, Signal } from "./types";
import { createLogger } from "./logger";

const log = createLogger("activity-log");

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
    combinedSpreadAtEntry: signal.combinedSpreadAtEntry,
    detectedAt: signal.detectedAt,
    totalCostPerContract: signal.totalCostPerContract,
  };
}

/**
 * Append one row to `activityLogs`. Failures are logged but do not throw
 * (trading flow must not depend on analytics writes).
 */
export async function recordActivity(
  base: Omit<ActivityLogEntry, "id" | "createdAt" | "paperTrade">,
): Promise<void> {
  const entry: ActivityLogEntry = {
    id: uuidv4(),
    createdAt: new Date().toISOString(),
    paperTrade: config.paperTrade,
    ...base,
  };
  try {
    await saveActivityLog(entry);
  } catch (err) {
    log.warn("Failed to write activity log", {
      kind: base.kind,
      ticker: base.ticker,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

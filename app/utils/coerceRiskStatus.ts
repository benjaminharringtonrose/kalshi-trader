import type { RiskStatus } from "./types";

/** Normalize Firestore payload so UI never sees undefined/NaN on numeric fields. */
export function coerceRiskStatus(raw: Record<string, unknown>): RiskStatus {
  const n = (v: unknown, fallback = 0) => {
    const x = Number(v);
    return Number.isFinite(x) ? x : fallback;
  };
  const nullableNum = (v: unknown): number | null => {
    if (v == null) return null;
    const x = Number(v);
    return Number.isFinite(x) ? x : null;
  };
  return {
    dailyNetRealizedPnl: n(raw.dailyNetRealizedPnl),
    dailyLossUsed: n(raw.dailyLossUsed),
    dailyLossLimit: n(raw.dailyLossLimit),
    openPositions: n(raw.openPositions),
    maxOpenPositions: n(raw.maxOpenPositions),
    capitalDeployed: n(raw.capitalDeployed),
    totalCapitalLimit: n(raw.totalCapitalLimit),
    paperBalance: nullableNum(raw.paperBalance),
    kalshiBalance: nullableNum(raw.kalshiBalance),
  };
}

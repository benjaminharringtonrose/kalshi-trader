import type { Fill } from "kalshi-typescript";
import type { TradeRecord } from "../types";
import { isFingerprintDuplicate } from "./kalshi-external-trade-sync";
import { isEarlyExitSettledTrade } from "./kalshi-settlement-pnl";
import type { RealSettlementPnl } from "./kalshi-settlement-pnl";
import {
  computeTradeSettlementPnl,
  isExternalImportTrade,
  pnlFromTradeFills,
  tradeNeedsComputedMarketFallback,
} from "./settlement-pnl-strategy";
import { buildFillsByOrderId } from "./settlement-pnl-strategy";
import { isExternalTrade } from "../utils/trade-filters";

export type SettledTrade = TradeRecord & { pnl: number; settledAt: string };

export type LossIssueKind =
  | "duplicate_order_id"
  | "fingerprint_duplicate"
  | "implausible_pnl"
  | "external_corrupted_pnl"
  | "missing_order_id"
  | "zero_contracts_settled"
  | "ticker_settlement_divergence"
  | "fill_pnl_mismatch"
  | "early_exit";

export type LossIssueSeverity = "high" | "medium" | "low";

export type LossIssue = {
  kind: LossIssueKind;
  severity: LossIssueSeverity;
  tradeIds: string[];
  ticker: string;
  message: string;
  storedPnl: number;
  suggestedPnl?: number;
  /** Estimated excess loss attributable to this issue (positive = inflated losses). */
  excessLossEstimate: number;
};

export type LossTradeRow = {
  id: string;
  ticker: string;
  pnl: number;
  totalCost: number;
  yesContracts: number;
  noContracts: number;
  external: boolean;
  paperTrade: boolean | undefined;
  strategy: string;
  entryReason: string;
  settledAt: string;
  yesOrderId: string;
  noOrderId: string;
  flags: string[];
};

export type TickerLossGroup = {
  ticker: string;
  tradeCount: number;
  totalPnl: number;
  totalLoss: number;
  totalCost: number;
  tradeIds: string[];
  kalshiSettlementPnl?: number;
  firestoreVsKalshiDelta?: number;
};

export type LossAnalysisReport = {
  generatedAt: string;
  scope: {
    totalDocuments: number;
    settledCount: number;
    lossCount: number;
    flatCount: number;
    winCount: number;
  };
  totals: {
    allSettledPnl: number;
    allLosses: number;
    liveBotLosses: number;
    externalLosses: number;
    paperLosses: number;
    lossesExcludingExternal: number;
    lossesExcludingPaper: number;
    lossesExcludingFlaggedHigh: number;
    adjustedPnlExcludingHighIssues: number;
  };
  issues: LossIssue[];
  issueSummary: Array<{
    kind: LossIssueKind;
    count: number;
    totalExcessLossEstimate: number;
  }>;
  worstLosses: LossTradeRow[];
  tickerGroups: TickerLossGroup[];
  duplicateGroups: Array<{
    key: string;
    tradeIds: string[];
    combinedPnl: number;
    kind: "order_id" | "fingerprint";
  }>;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normOrderId(id: string | undefined): string {
  return (id ?? "").trim();
}

function heldSide(t: TradeRecord): "yes" | "no" | "both" | "none" {
  const y = t.yesContracts > 0;
  const n = t.noContracts > 0;
  if (y && n) return "both";
  if (y) return "yes";
  if (n) return "no";
  return "none";
}

export function pnlBounds(trade: TradeRecord): {
  maxWin: number;
  maxLoss: number;
} {
  const maxWin = round2(
    trade.yesContracts + trade.noContracts - trade.totalCost,
  );
  const maxLoss = round2(-trade.totalCost);
  return { maxWin, maxLoss };
}

export function isImplausiblePnl(trade: TradeRecord, pnl: number): boolean {
  const { maxWin, maxLoss } = pnlBounds(trade);
  return pnl > maxWin + 0.05 || pnl < maxLoss - 0.05;
}

function isPaperTrade(trade: TradeRecord): boolean {
  return trade.paperTrade === true;
}

function asSettled(trades: TradeRecord[]): SettledTrade[] {
  return trades.filter(
    (t): t is SettledTrade =>
      t.status === "settled" && t.pnl !== null && t.settledAt !== null,
  );
}

function lossesOnly(settled: SettledTrade[]): SettledTrade[] {
  return settled.filter((t) => t.pnl < -0.005);
}

function fingerprintKey(t: TradeRecord): string | null {
  const side = heldSide(t);
  if (side === "none" || side === "both") return null;
  const contracts = side === "yes" ? t.yesContracts : t.noContracts;
  if (contracts <= 0) return null;
  return `${t.ticker}|${side}|${contracts}|${round2(t.totalCost)}`;
}

function findDuplicateOrderIds(trades: TradeRecord[]): Map<string, string[]> {
  const byOrder = new Map<string, string[]>();
  for (const t of trades) {
    for (const oid of [normOrderId(t.yesOrderId), normOrderId(t.noOrderId)]) {
      if (!oid) continue;
      const arr = byOrder.get(oid) ?? [];
      arr.push(t.id);
      byOrder.set(oid, arr);
    }
  }
  const dupes = new Map<string, string[]>();
  for (const [oid, ids] of byOrder) {
    const unique = [...new Set(ids)];
    if (unique.length > 1) dupes.set(oid, unique);
  }
  return dupes;
}

function findFingerprintGroups(trades: TradeRecord[]): Map<string, string[]> {
  const byFp = new Map<string, string[]>();
  for (const t of trades) {
    const key = fingerprintKey(t);
    if (!key) continue;
    const arr = byFp.get(key) ?? [];
    arr.push(t.id);
    byFp.set(key, arr);
  }
  const out = new Map<string, string[]>();
  for (const [key, ids] of byFp) {
    if (ids.length > 1) out.set(key, ids);
  }
  return out;
}

export type AnalyzeLossesOptions = {
  /** Kalshi settlement P&L keyed by ticker (live account). */
  settlementByTicker?: Map<string, RealSettlementPnl>;
  /** Kalshi fills for per-order P&L checks. */
  fills?: Fill[];
  /** Market result by ticker for hold-to-expiry expected P&L. */
  marketResultByTicker?: Map<string, "yes" | "no">;
};

export function analyzeLosses(
  trades: TradeRecord[],
  options: AnalyzeLossesOptions = {},
): LossAnalysisReport {
  const settled = asSettled(trades);
  const lossTrades = lossesOnly(settled);
  const issues: LossIssue[] = [];
  const tradeById = new Map(trades.map((t) => [t.id, t]));
  const fillsByOrderId = options.fills?.length
    ? buildFillsByOrderId(options.fills)
    : null;

  const duplicateOrderIds = findDuplicateOrderIds(trades);
  for (const [orderId, tradeIds] of duplicateOrderIds) {
    const rows = tradeIds
      .map((id) => tradeById.get(id))
      .filter((t): t is TradeRecord => t !== undefined);
    const lossRows = rows.filter((t) => (t.pnl ?? 0) < -0.005);
    const storedPnl = round2(lossRows.reduce((s, t) => s + (t.pnl ?? 0), 0));
    const worstLoss =
      lossRows.length > 0 ? Math.min(...lossRows.map((t) => t.pnl!)) : 0;
    issues.push({
      kind: "duplicate_order_id",
      severity: "high",
      tradeIds,
      ticker: rows[0]?.ticker ?? "",
      message: `Order id ${orderId} appears on ${tradeIds.length} trade docs`,
      storedPnl,
      excessLossEstimate: round2(Math.max(0, -storedPnl - -worstLoss)),
    });
  }

  const fingerprintGroups = findFingerprintGroups(settled);
  for (const [key, tradeIds] of fingerprintGroups) {
    const rows = tradeIds
      .map((id) => tradeById.get(id))
      .filter((t): t is SettledTrade => t !== undefined);
    const storedPnl = round2(rows.reduce((s, t) => s + t.pnl, 0));
    if (storedPnl >= -0.005) continue;
    const worst = Math.min(...rows.map((t) => t.pnl));
    issues.push({
      kind: "fingerprint_duplicate",
      severity: "high",
      tradeIds,
      ticker: rows[0]?.ticker ?? "",
      message: `Likely duplicate rows (${key})`,
      storedPnl,
      excessLossEstimate: round2(Math.max(0, -storedPnl - -worst)),
    });
  }

  for (const t of lossTrades) {
    if (isEarlyExitSettledTrade(t)) {
      issues.push({
        kind: "early_exit",
        severity: "low",
        tradeIds: [t.id],
        ticker: t.ticker,
        message: "Closed via Kalshi app sync (early exit)",
        storedPnl: t.pnl,
        excessLossEstimate: 0,
      });
      continue;
    }

    if (t.yesContracts <= 0 && t.noContracts <= 0) {
      issues.push({
        kind: "zero_contracts_settled",
        severity: "high",
        tradeIds: [t.id],
        ticker: t.ticker,
        message: "Settled loss with zero contracts",
        storedPnl: t.pnl,
        excessLossEstimate: round2(Math.max(0, -t.pnl)),
      });
    }

    if (isImplausiblePnl(t, t.pnl)) {
      const { maxWin, maxLoss } = pnlBounds(t);
      const clamped = Math.max(maxLoss, Math.min(maxWin, t.pnl));
      issues.push({
        kind: "implausible_pnl",
        severity: "high",
        tradeIds: [t.id],
        ticker: t.ticker,
        message: `P&L ${t.pnl.toFixed(2)} outside [${maxLoss.toFixed(2)}, ${maxWin.toFixed(2)}]`,
        storedPnl: t.pnl,
        suggestedPnl: clamped,
        excessLossEstimate: round2(Math.max(0, clamped - t.pnl)),
      });
    }

    if (isExternalImportTrade(t) && tradeNeedsComputedMarketFallback(t)) {
      const { maxWin, maxLoss } = pnlBounds(t);
      const clamped = Math.max(maxLoss, Math.min(maxWin, t.pnl));
      issues.push({
        kind: "external_corrupted_pnl",
        severity: "high",
        tradeIds: [t.id],
        ticker: t.ticker,
        message: "External import with implausible or missing P&L",
        storedPnl: t.pnl,
        suggestedPnl: clamped,
        excessLossEstimate: round2(Math.max(0, clamped - t.pnl)),
      });
    }

    if (
      !isExternalTrade(t) &&
      !normOrderId(t.yesOrderId) &&
      !normOrderId(t.noOrderId)
    ) {
      issues.push({
        kind: "missing_order_id",
        severity: "medium",
        tradeIds: [t.id],
        ticker: t.ticker,
        message: "Bot trade missing Kalshi order ids",
        storedPnl: t.pnl,
        excessLossEstimate: 0,
      });
    }

    if (fillsByOrderId && !isEarlyExitSettledTrade(t)) {
      const result = options.marketResultByTicker?.get(t.ticker) ?? null;
      const fillPnl = pnlFromTradeFills(t, fillsByOrderId, result);
      if (fillPnl !== null && Math.abs(fillPnl - t.pnl) > 0.5) {
        issues.push({
          kind: "fill_pnl_mismatch",
          severity: "high",
          tradeIds: [t.id],
          ticker: t.ticker,
          message: `Stored P&L ${t.pnl.toFixed(2)} vs fills ${fillPnl.toFixed(2)}`,
          storedPnl: t.pnl,
          suggestedPnl: fillPnl,
          excessLossEstimate: round2(Math.max(0, fillPnl - t.pnl)),
        });
      }
    }

    const result = options.marketResultByTicker?.get(t.ticker);
    if (
      (result === "yes" || result === "no") &&
      !isEarlyExitSettledTrade(t) &&
      !fillsByOrderId
    ) {
      const expected = computeTradeSettlementPnl(t, result);
      if (Math.abs(expected - t.pnl) > 0.5 && !isExternalImportTrade(t)) {
        issues.push({
          kind: "fill_pnl_mismatch",
          severity: "medium",
          tradeIds: [t.id],
          ticker: t.ticker,
          message: `Stored P&L ${t.pnl.toFixed(2)} vs market result ${expected.toFixed(2)}`,
          storedPnl: t.pnl,
          suggestedPnl: expected,
          excessLossEstimate: round2(Math.max(0, expected - t.pnl)),
        });
      }
    }
  }

  const byTicker = new Map<string, SettledTrade[]>();
  for (const t of settled) {
    const arr = byTicker.get(t.ticker) ?? [];
    arr.push(t);
    byTicker.set(t.ticker, arr);
  }
  for (const [ticker, rows] of byTicker) {
    const settlement = options.settlementByTicker?.get(ticker);
    if (!settlement) continue;
    const firestoreSum = round2(rows.reduce((s, t) => s + t.pnl, 0));
    const delta = round2(firestoreSum - settlement.pnl);
    if (Math.abs(delta) <= 0.5) continue;
    const lossRows = rows.filter((t) => t.pnl < -0.005);
    if (lossRows.length === 0 && settlement.pnl >= -0.005) continue;
    issues.push({
      kind: "ticker_settlement_divergence",
      severity: rows.length > 1 ? "high" : "medium",
      tradeIds: rows.map((t) => t.id),
      ticker,
      message: `Firestore sum ${firestoreSum.toFixed(2)} vs Kalshi settlement ${settlement.pnl.toFixed(2)} (${rows.length} rows)`,
      storedPnl: firestoreSum,
      suggestedPnl: settlement.pnl,
      excessLossEstimate: round2(Math.max(0, firestoreSum - settlement.pnl)),
    });
  }

  const highIssueTradeIds = new Set<string>();
  for (const issue of issues) {
    if (issue.severity !== "high") continue;
    if (issue.excessLossEstimate <= 0 && issue.kind !== "duplicate_order_id")
      continue;
    for (const id of issue.tradeIds) highIssueTradeIds.add(id);
  }

  const allSettledPnl = round2(settled.reduce((s, t) => s + t.pnl, 0));
  const allLosses = round2(lossTrades.reduce((s, t) => s + t.pnl, 0));
  const externalLosses = round2(
    lossTrades.filter(isExternalTrade).reduce((s, t) => s + t.pnl, 0),
  );
  const paperLosses = round2(
    lossTrades.filter(isPaperTrade).reduce((s, t) => s + t.pnl, 0),
  );
  const liveBotLosses = round2(
    lossTrades
      .filter((t) => !isExternalTrade(t) && !isPaperTrade(t))
      .reduce((s, t) => s + t.pnl, 0),
  );
  const lossesExcludingExternal = round2(
    lossTrades
      .filter((t) => !isExternalTrade(t))
      .reduce((s, t) => s + t.pnl, 0),
  );
  const lossesExcludingPaper = round2(
    lossTrades.filter((t) => !isPaperTrade(t)).reduce((s, t) => s + t.pnl, 0),
  );

  let lossesExcludingFlaggedHigh = 0;
  for (const t of lossTrades) {
    if (highIssueTradeIds.has(t.id)) continue;
    lossesExcludingFlaggedHigh += t.pnl;
  }
  lossesExcludingFlaggedHigh = round2(lossesExcludingFlaggedHigh);

  const excessByTrade = new Map<string, number>();
  for (const issue of issues) {
    if (issue.severity !== "high" || issue.excessLossEstimate <= 0) continue;
    for (const id of issue.tradeIds) {
      const prev = excessByTrade.get(id) ?? 0;
      excessByTrade.set(id, Math.max(prev, issue.excessLossEstimate));
    }
  }
  const totalExcessHigh = round2(
    [...excessByTrade.values()].reduce((s, v) => s + v, 0),
  );

  const issueSummaryMap = new Map<
    LossIssueKind,
    { count: number; totalExcessLossEstimate: number }
  >();
  for (const issue of issues) {
    const cur = issueSummaryMap.get(issue.kind) ?? {
      count: 0,
      totalExcessLossEstimate: 0,
    };
    cur.count += 1;
    cur.totalExcessLossEstimate = round2(
      cur.totalExcessLossEstimate + issue.excessLossEstimate,
    );
    issueSummaryMap.set(issue.kind, cur);
  }

  const issueFlagsByTrade = new Map<string, string[]>();
  for (const issue of issues) {
    for (const id of issue.tradeIds) {
      const arr = issueFlagsByTrade.get(id) ?? [];
      if (!arr.includes(issue.kind)) arr.push(issue.kind);
      issueFlagsByTrade.set(id, arr);
    }
  }

  const worstLosses: LossTradeRow[] = [...lossTrades]
    .sort((a, b) => a.pnl - b.pnl)
    .slice(0, 25)
    .map((t) => ({
      id: t.id,
      ticker: t.ticker,
      pnl: t.pnl,
      totalCost: t.totalCost,
      yesContracts: t.yesContracts,
      noContracts: t.noContracts,
      external: isExternalTrade(t),
      paperTrade: t.paperTrade,
      strategy: t.strategy ?? "",
      entryReason: (t.entryReason ?? "").slice(0, 120),
      settledAt: t.settledAt,
      yesOrderId: t.yesOrderId,
      noOrderId: t.noOrderId,
      flags: issueFlagsByTrade.get(t.id) ?? [],
    }));

  const tickerGroups: TickerLossGroup[] = [];
  const byTickerLoss = new Map<string, SettledTrade[]>();
  for (const t of lossTrades) {
    const arr = byTickerLoss.get(t.ticker) ?? [];
    arr.push(t);
    byTickerLoss.set(t.ticker, arr);
  }
  for (const [ticker, rows] of byTickerLoss) {
    const totalPnl = round2(rows.reduce((s, t) => s + t.pnl, 0));
    const settlement = options.settlementByTicker?.get(ticker);
    tickerGroups.push({
      ticker,
      tradeCount: rows.length,
      totalPnl,
      totalLoss: totalPnl,
      totalCost: round2(rows.reduce((s, t) => s + t.totalCost, 0)),
      tradeIds: rows.map((t) => t.id),
      kalshiSettlementPnl: settlement?.pnl,
      firestoreVsKalshiDelta:
        settlement !== undefined
          ? round2(totalPnl - settlement.pnl)
          : undefined,
    });
  }
  tickerGroups.sort((a, b) => a.totalPnl - b.totalPnl);

  const duplicateGroups: LossAnalysisReport["duplicateGroups"] = [];
  for (const [orderId, tradeIds] of duplicateOrderIds) {
    const rows = tradeIds
      .map((id) => tradeById.get(id))
      .filter((t): t is TradeRecord => t !== undefined);
    duplicateGroups.push({
      key: `order:${orderId}`,
      tradeIds,
      combinedPnl: round2(rows.reduce((s, t) => s + (t.pnl ?? 0), 0)),
      kind: "order_id",
    });
  }
  for (const [key, tradeIds] of fingerprintGroups) {
    const rows = tradeIds
      .map((id) => tradeById.get(id))
      .filter((t): t is TradeRecord => t !== undefined);
    duplicateGroups.push({
      key: `fp:${key}`,
      tradeIds,
      combinedPnl: round2(rows.reduce((s, t) => s + (t.pnl ?? 0), 0)),
      kind: "fingerprint",
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    scope: {
      totalDocuments: trades.length,
      settledCount: settled.length,
      lossCount: lossTrades.length,
      flatCount: settled.filter((t) => Math.abs(t.pnl) <= 0.005).length,
      winCount: settled.filter((t) => t.pnl > 0.005).length,
    },
    totals: {
      allSettledPnl,
      allLosses,
      liveBotLosses,
      externalLosses,
      paperLosses,
      lossesExcludingExternal,
      lossesExcludingPaper,
      lossesExcludingFlaggedHigh,
      adjustedPnlExcludingHighIssues: round2(allSettledPnl + totalExcessHigh),
    },
    issues,
    issueSummary: [...issueSummaryMap.entries()]
      .map(([kind, v]) => ({ kind, ...v }))
      .sort((a, b) => b.totalExcessLossEstimate - a.totalExcessLossEstimate),
    worstLosses,
    tickerGroups,
    duplicateGroups,
  };
}

/** Used by tests and import dedupe heuristics parity. */
export function wouldFingerprintDuplicate(
  trades: TradeRecord[],
  candidate: Pick<
    TradeRecord,
    | "ticker"
    | "yesContracts"
    | "noContracts"
    | "totalCost"
    | "yesOrderId"
    | "noOrderId"
  >,
  side: "yes" | "no",
): boolean {
  const contracts =
    side === "yes" ? candidate.yesContracts : candidate.noContracts;
  return isFingerprintDuplicate(
    trades,
    candidate.ticker,
    side,
    contracts,
    candidate.totalCost,
  );
}

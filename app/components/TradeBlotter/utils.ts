import type { TradeRecord } from "../../utils/types";
import { priceCardAiEntryLabelFromTrade } from "../LivePrices/aiEntryLabel";
import type { TradeBlotterAiOutcome } from "./AiBadge";

/** Round away IEEE float noise before formatting (e.g. 534.3199999999999 → 534.32). */
export function roundToDecimals(n: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((n + Number.EPSILON) * factor) / factor;
}

/** Contract count for YES/NO leg display (nearest integer). */
export function formatBlotterContracts(contracts: number): string {
  return String(Math.round(contracts));
}

export function formatBlotterPrice(price: number): string {
  return roundToDecimals(price, 2).toFixed(2);
}

export function formatBlotterLeg(contracts: number, price: number): string {
  return `${formatBlotterContracts(contracts)}@${formatBlotterPrice(price)}`;
}

export function formatBlotterMoney(amount: number): string {
  return roundToDecimals(amount, 2).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Kalshi prefix stripped for SYM column (e.g. KXSOL15M-… → SOL). */
export function formatBlotterSymbol(ticker: string): string {
  return ticker.replace(/^KX/, "").replace(/\d.*$/, "");
}

/** Open / partial only — used for the OPEN section of the blotter. */
export function isOpenSectionTrade(t: TradeRecord): boolean {
  return t.status === "open" || t.status === "partial";
}

export function isPendingTrade(t: TradeRecord): boolean {
  return t.status === "pending";
}

/** Any trade still treated as live for P&L previews (open, partial, or pending). */
export function isOpenTrade(t: TradeRecord): boolean {
  return isOpenSectionTrade(t) || isPendingTrade(t);
}

/**
 * Best-case P&L if the held side wins at $1/contract (Kalshi binary), minus this row's
 * `totalCost` — same idea as executor "max win P&L" (`contracts * 1 - totalCost`).
 * Uses YES leg if any YES contracts, else NO (matches exit-monitor holding side).
 */
export function predictedMaxWinPnl(trade: TradeRecord): number | null {
  if (!isOpenTrade(trade)) return null;
  const holdingYes = trade.yesContracts > 0;
  const contracts = holdingYes ? trade.yesContracts : trade.noContracts;
  if (contracts <= 0) return null;
  return Math.round((contracts * 1.0 - trade.totalCost) * 100) / 100;
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatClose(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString([], {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Strike price parsed from Kalshi market title (e.g. "Above $639.22?"). */
export function parseBlotterStrike(title: string | undefined | null): number | null {
  if (!title) return null;
  const m = title.match(/\$([\d,]+\.?\d*)/);
  if (!m) return null;
  const val = parseFloat(m[1].replace(/,/g, ""));
  return Number.isFinite(val) && val > 0 ? val : null;
}

export function formatBlotterStrike(title: string | undefined | null): string {
  const strike = parseBlotterStrike(title);
  if (strike === null) return "—";
  return `$${formatBlotterMoney(strike)}`;
}

/** AI entry prediction for blotter badges (confidence % with win/loss color). */
export function tradeBlotterAiOutcome(
  trade: TradeRecord,
  confidenceThreshold?: number,
): TradeBlotterAiOutcome {
  const label = priceCardAiEntryLabelFromTrade(trade, confidenceThreshold);
  if (label === "predicted_win") return "win";
  if (label === "predicted_loss") return "loss";
  return "na";
}

export function formatBlotterAiConfidence(prob: number): string {
  return `${Math.round(prob * 100)}%`;
}

export function tradeBlotterAiBadge(
  trade: TradeRecord,
  confidenceThreshold?: number,
): { outcome: TradeBlotterAiOutcome; label: string } {
  const outcome = tradeBlotterAiOutcome(trade, confidenceThreshold);
  if (outcome === "na") return { outcome, label: "N/A" };
  const prob = trade.aiPredWinProb;
  if (prob == null || !Number.isFinite(prob)) {
    return { outcome, label: outcome === "win" ? "WIN" : "LOSS" };
  }
  const pct = formatBlotterAiConfidence(prob);
  const verdict = outcome === "win" ? "WIN" : "LOSS";
  return { outcome, label: `${verdict} - ${pct}` };
}

/** Flex proportions for each column (applied on a row with explicit total width). */
export const tradeBlotterCol = {
  opened: 3,
  ticker: 2.5,
  strike: 4,
  close: 5,
  yes: 4,
  no: 4,
  edge: 3.5,
  cost: 3.5,
  source: 3.5,
  ai: 4,
  pnl: 3.5,
} as const;

/** Minimum pixel widths so numeric/time columns stay readable; title can shrink. */
export const tradeBlotterColMin = {
  opened: 52,
  ticker: 44,
  strike: 72,
  close: 82,
  yes: 56,
  no: 56,
  edge: 46,
  cost: 54,
  source: 44,
  ai: 72,
  pnl: 56,
} as const;

export type TradeBlotterColKey = keyof typeof tradeBlotterCol;

export type TradeBlotterColLayoutOptions = {
  mobile?: boolean;
};

export function tradeBlotterColLayout(
  key: TradeBlotterColKey,
  options?: TradeBlotterColLayoutOptions,
) {
  const mobile = options?.mobile ?? false;
  let flex: number = tradeBlotterCol[key];
  let minWidth: number = tradeBlotterColMin[key];
  if (mobile) {
    if (key === "close") {
      flex = 4.5;
      minWidth = 76;
    } else if (key === "ai") {
      flex = 6;
      minWidth = 96;
    } else if (key === "pnl") {
      flex = 5;
      minWidth = 80;
    }
  }
  return {
    flex,
    minWidth,
    flexShrink: key === "strike" ? 1 : 0,
  };
}

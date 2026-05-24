import type { TradeRecord } from "../../utils/types";

/** Round away IEEE float noise before formatting (e.g. 534.3199999999999 → 534.32). */
export function roundToDecimals(n: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((n + Number.EPSILON) * factor) / factor;
}

/** Contract count for YES/NO leg display (integers when whole, else 2 dp). */
export function formatBlotterContracts(contracts: number): string {
  const rounded = roundToDecimals(contracts, 2);
  if (Math.abs(rounded - Math.round(rounded)) < 1e-6) {
    return String(Math.round(rounded));
  }
  return rounded.toFixed(2);
}

export function formatBlotterPrice(price: number): string {
  return roundToDecimals(price, 2).toFixed(2);
}

export function formatBlotterLeg(contracts: number, price: number): string {
  return `${formatBlotterContracts(contracts)}@${formatBlotterPrice(price)}`;
}

export function formatBlotterMoney(amount: number): string {
  return roundToDecimals(amount, 2).toFixed(2);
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

/** Flex proportions for each column (applied on a row with explicit total width). */
export const tradeBlotterCol = {
  opened: 3,
  ticker: 2.5,
  title: 7,
  close: 5,
  yes: 4.5,
  no: 4.5,
  edge: 3.5,
  cost: 3.5,
  fees: 3,
  pnl: 3.5,
  status: 4,
} as const;

/** Minimum pixel widths so numeric/time columns stay readable; title can shrink. */
export const tradeBlotterColMin = {
  opened: 52,
  ticker: 38,
  title: 100,
  close: 82,
  yes: 62,
  no: 62,
  edge: 46,
  cost: 54,
  fees: 44,
  pnl: 56,
  status: 72,
} as const;

/** Slightly wider YES/NO on narrow viewports (e.g. phone / single-column dashboard). */
const tradeBlotterLegColMobile = {
  yes: { flex: 5.5, minWidth: 76 },
  no: { flex: 5.5, minWidth: 76 },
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
  const legMobile =
    mobile && (key === "yes" || key === "no")
      ? tradeBlotterLegColMobile[key]
      : null;
  return {
    flex: legMobile?.flex ?? tradeBlotterCol[key],
    minWidth: legMobile?.minWidth ?? tradeBlotterColMin[key],
    flexShrink: key === "title" ? 1 : 0,
  };
}

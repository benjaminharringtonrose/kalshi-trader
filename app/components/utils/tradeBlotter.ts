import type { TradeRecord } from "../../lib/types";

export function isOpenTrade(t: TradeRecord): boolean {
  return t.status === "open" || t.status === "partial";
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
  status: 3.5,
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
  status: 58,
} as const;

export type TradeBlotterColKey = keyof typeof tradeBlotterCol;

export function tradeBlotterColLayout(key: TradeBlotterColKey) {
  return {
    flex: tradeBlotterCol[key],
    minWidth: tradeBlotterColMin[key],
    flexShrink: key === "title" ? 1 : 0,
  };
}

import type { TradeRecord } from "./types";

const LIVE_STATUSES = new Set<TradeRecord["status"]>([
  "open",
  "partial",
  "pending",
]);

export function isLiveTradeStatus(status: TradeRecord["status"]): boolean {
  return LIVE_STATUSES.has(status);
}

export function liveTradesFromRecent(recent: TradeRecord[]): TradeRecord[] {
  return recent
    .filter((t) => isLiveTradeStatus(t.status))
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
}

/** Union open-query rows with live rows from the recent snapshot (recent wins on id). */
export function mergeLiveTrades(
  fromOpenStatusQuery: TradeRecord[],
  recent: TradeRecord[],
): TradeRecord[] {
  const byId = new Map<string, TradeRecord>();
  for (const t of fromOpenStatusQuery) {
    if (t.id) byId.set(t.id, t);
  }
  for (const t of recent) {
    if (!isLiveTradeStatus(t.status) || !t.id) continue;
    byId.set(t.id, t);
  }
  return [...byId.values()].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

import type { TradeRecord } from "./types";
import { liveTradesFromRecent } from "./mergeLiveTrades";

/** Signature of live rows visible in the recent-trades listener slice. */
export function liveTradesRecentSignature(recent: TradeRecord[]): string {
  return liveTradesFromRecent(recent)
    .map((t) => `${t.id}\0${t.status}\0${t.yesContracts}\0${t.noContracts}`)
    .join("\n");
}

/**
 * Whether to run the open-status `getDocs` supplement. We intentionally avoid a
 * second `onSnapshot` on `trades`; this one-shot query catches open rows that
 * fall outside the recent-N listener window.
 */
export function shouldRefreshLiveTradesSupplement(
  recent: TradeRecord[],
  previousSignature: string | null,
): boolean {
  if (previousSignature === null) return true;
  return liveTradesRecentSignature(recent) !== previousSignature;
}

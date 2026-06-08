import { useEffect, useRef } from "react";
import { useDispatch } from "react-redux";
import { useAppSelector } from "../store/store";
import {
  selectFullHistoryTrades,
  selectRecentTrades,
} from "../store/selectors";
import { fetchAllTradesOnce } from "../utils/fetchAllTrades";
import { setFullHistoryTrades } from "../store/tradesSlice";
import type { TradeRecord } from "../utils/types";

/** Stable signature of settled trades visible in the recent listener. */
export function settlementEpochFromTrades(trades: TradeRecord[]): string {
  let count = 0;
  let maxSettledAt = "";
  for (const t of trades) {
    if (t.status !== "settled" || t.settledAt == null) continue;
    count += 1;
    if (t.settledAt > maxSettledAt) maxSettledAt = t.settledAt;
  }
  return `${count}:${maxSettledAt}`;
}

const SETTLEMENT_REFRESH_DEBOUNCE_MS = 800;

/**
 * When the user has already loaded full trade history (P&L refresh), re-run
 * `fetchAllTradesOnce` after new settlements appear on the realtime recent slice.
 * Same data path as the P&L chart refresh button — no trading-engine change required.
 */
export function useAutoRefreshFullHistoryTrades(): void {
  const dispatch = useDispatch();
  const recentTrades = useAppSelector(selectRecentTrades);
  const fullHistoryTrades = useAppSelector(selectFullHistoryTrades);
  const epoch = settlementEpochFromTrades(recentTrades);
  const prevEpochRef = useRef<string | null>(null);
  const refreshGenRef = useRef(0);

  useEffect(() => {
    if (fullHistoryTrades === null) {
      prevEpochRef.current = epoch;
      return;
    }

    if (prevEpochRef.current === null) {
      prevEpochRef.current = epoch;
      return;
    }

    if (epoch === prevEpochRef.current) return;
    prevEpochRef.current = epoch;

    const gen = ++refreshGenRef.current;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const all = await fetchAllTradesOnce();
          console.log("refetching trades via auto-refresh...");
          if (gen !== refreshGenRef.current) return;
          dispatch(setFullHistoryTrades(all));
        } catch (err) {
          console.warn("[useAutoRefreshFullHistoryTrades] refresh failed", err);
        }
      })();
    }, SETTLEMENT_REFRESH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [dispatch, epoch, fullHistoryTrades]);
}

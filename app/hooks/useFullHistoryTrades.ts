import { useCallback, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { fetchAllTradesOnce } from "../lib/fetchAllTrades";
import { setFullHistoryTrades } from "../store/tradesSlice";

/**
 * Shared dataset for P&L chart and Analytics: full Firestore fetch only when the user
 * calls `loadFullHistory`, else last N trades from the realtime listener (no automatic
 * full collection read on navigation).
 */
export function useFullHistoryTrades() {
  const dispatch = useDispatch();
  const recentTrades = useSelector((s: RootState) => s.trades.recentTrades);
  const fullHistoryTrades = useSelector(
    (s: RootState) => s.trades.fullHistoryTrades,
  );
  const fullHistoryStale = useSelector(
    (s: RootState) => s.trades.fullHistoryStale,
  );
  const datasetTrades = fullHistoryTrades ?? recentTrades;
  const isPartialDataset = fullHistoryTrades === null;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFullHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const all = await fetchAllTradesOnce();
      dispatch(setFullHistoryTrades(all));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [dispatch]);

  return {
    recentTrades,
    fullHistoryTrades,
    fullHistoryStale,
    datasetTrades,
    isPartialDataset,
    loadFullHistory,
    loading,
    error,
  };
}

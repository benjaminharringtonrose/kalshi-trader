import { useCallback, useState } from "react";
import { useDispatch } from "react-redux";
import { useAppSelector } from "../store/store";
import {
  selectFullHistoryStale,
  selectFullHistoryTrades,
  selectRecentTrades,
} from "../store/selectors";
import { fetchAllTradesOnce } from "../utils/fetchAllTrades";
import { setFullHistoryTrades } from "../store/tradesSlice";

/**
 * Shared dataset for P&L chart and Analytics: full Firestore fetch only when the user
 * calls `loadFullHistory`, else last N trades from the realtime listener (no automatic
 * full collection read on navigation).
 */
export function useFullHistoryTrades() {
  const dispatch = useDispatch();
  const recentTrades = useAppSelector(selectRecentTrades);
  const fullHistoryTrades = useAppSelector(selectFullHistoryTrades);
  const fullHistoryStale = useAppSelector(selectFullHistoryStale);
  const datasetTrades = fullHistoryTrades ?? recentTrades;
  const isPartialDataset = fullHistoryTrades === null;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFullHistory = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    setError(null);
    try {
      const all = await fetchAllTradesOnce();
      dispatch(setFullHistoryTrades(all));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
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

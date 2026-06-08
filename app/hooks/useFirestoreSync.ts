import { useEffect } from "react";
import { useAppDispatch } from "../store/store";
import { acquireFirestoreSyncSession } from "../utils/firestoreSyncSession";
import { useAutoRefreshFullHistoryTrades } from "./useAutoRefreshFullHistoryTrades";

/**
 * Single app entry for Firestore realtime sync. Collection listeners are
 * registered once via `acquireFirestoreSyncSession` (refcounted singleton).
 *
 * `trades` has one `onSnapshot` (recent N by createdAt). Open rows outside that
 * window are merged via a debounced `getDocs` — not a second listener — so we
 * never attach two listeners to the same collection.
 */
export function useFirestoreSync() {
  useAutoRefreshFullHistoryTrades();
  const dispatch = useAppDispatch();

  useEffect(() => acquireFirestoreSyncSession(dispatch), [dispatch]);
}

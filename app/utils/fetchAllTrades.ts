import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { firestore } from "./firebase";
import { filterTrackedTrades } from "./tradeFilters";
import type { TradeRecord } from "./types";

/**
 * One-time fetch of every trade doc (charged: 1 read per document). Used only from
 * explicit user actions (e.g. “Load full history” on P&L / Analytics), not on tab
 * navigation or mount — see `useFullHistoryTrades`.
 */
export async function fetchAllTradesOnce(): Promise<TradeRecord[]> {
  const q = query(
    collection(firestore, "trades"),
    orderBy("createdAt", "desc"),
  );
  const snap = await getDocs(q);
  return filterTrackedTrades(
    snap.docs.map((d) => d.data() as TradeRecord),
  );
}

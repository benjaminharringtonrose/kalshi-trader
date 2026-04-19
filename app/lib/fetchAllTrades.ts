import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { firestore } from "./firebase";
import type { TradeRecord } from "./types";

/** One-time fetch of every trade doc (charged: 1 read per document). Use for charts, not realtime. */
export async function fetchAllTradesOnce(): Promise<TradeRecord[]> {
  const q = query(
    collection(firestore, "trades"),
    orderBy("createdAt", "desc"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as TradeRecord);
}

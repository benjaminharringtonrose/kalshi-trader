import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type QuerySnapshot,
  type Unsubscribe,
} from "firebase/firestore";
import type { AppDispatch } from "../store/store";
import { firestore } from "./firebase";
import type {
  AiModelStatus,
  Alert,
  BotStatus,
  OpenPosition,
  RiskStatus,
  RuntimeConfig,
  ScannedMarket,
  Signal,
  TradeRecord,
} from "./types";
import { coerceRiskStatus } from "./coerceRiskStatus";
import {
  liveTradesFromRecent,
  mergeLiveTrades,
} from "./mergeLiveTrades";
import {
  shouldRefreshLiveTradesSupplement,
  liveTradesRecentSignature,
} from "./liveTradesSupplement";
import {
  setAiModel,
  setConfig,
  setConnected,
  setRisk,
  setStatus,
} from "../store/botSlice";
import {
  RECENT_TRADES_LISTENER_LIMIT,
  setLiveTrades,
  setRecentTrades,
} from "../store/tradesSlice";
import { setPositions } from "../store/positionsSlice";
import { setSignalsAndScanned } from "../store/signalsSlice";
import { setAlerts } from "../store/alertsSlice";
import { filterTrackedTrades } from "./tradeFilters";

const LIVE_TRADES_SUPPLEMENT_MS = 400;

/** At most one realtime listener per top-level collection (dev guard). */
const activeCollectionListeners = new Map<string, string>();

const liveTradesByStatusQuery = query(
  collection(firestore, "trades"),
  where("status", "in", ["open", "partial", "pending"]),
);

function tradeFromDoc(
  id: string,
  data: Record<string, unknown>,
): TradeRecord {
  return { ...data, id } as TradeRecord;
}

function registerCollectionListener(
  collectionId: string,
  queryLabel: string,
): void {
  const existing = activeCollectionListeners.get(collectionId);
  if (existing) {
    const message =
      `[firestoreSyncSession] Duplicate listener on "${collectionId}" ` +
      `(${queryLabel}); already listening via ${existing}. ` +
      `Each collection should have at most one onSnapshot — extend useFirestoreSync instead.`;
    if (__DEV__) {
      throw new Error(message);
    }
    console.warn(message);
    return;
  }
  activeCollectionListeners.set(collectionId, queryLabel);
}

function unregisterCollectionListener(collectionId: string): void {
  activeCollectionListeners.delete(collectionId);
}

function subscribeCollectionQuery(
  collectionId: string,
  queryLabel: string,
  subscribe: (onNext: (snap: QuerySnapshot) => void) => Unsubscribe,
  onNext: (snap: QuerySnapshot) => void,
): Unsubscribe {
  registerCollectionListener(collectionId, queryLabel);
  const unsub = subscribe(onNext);
  return () => {
    unsub();
    unregisterCollectionListener(collectionId);
  };
}

let sessionRefCount = 0;
let sessionCleanup: (() => void) | null = null;

/**
 * App-wide Firestore realtime sync. Refcounted so mounting the hook twice
 * (e.g. Strict Mode or accidental duplicate) does not open duplicate listeners.
 */
export function acquireFirestoreSyncSession(dispatch: AppDispatch): () => void {
  if (sessionRefCount === 0) {
    sessionCleanup = startFirestoreSyncSession(dispatch);
  }
  sessionRefCount += 1;

  return () => {
    sessionRefCount -= 1;
    if (sessionRefCount <= 0) {
      sessionRefCount = 0;
      sessionCleanup?.();
      sessionCleanup = null;
    }
  };
}

function startFirestoreSyncSession(dispatch: AppDispatch): () => void {
  const unsubscribers: Unsubscribe[] = [];
  const lastRiskRef: { current: RiskStatus | null } = { current: null };
  let liveSupplementTimer: ReturnType<typeof setTimeout> | null = null;
  let liveSupplementGen = 0;
  let liveRecentSignature: string | null = null;

  const supplementLiveTrades = async (recent: TradeRecord[]) => {
    const gen = ++liveSupplementGen;
    try {
      const snap = await getDocs(liveTradesByStatusQuery);
      if (gen !== liveSupplementGen) return;
      const fromQuery = filterTrackedTrades(
        snap.docs.map((d) =>
          tradeFromDoc(d.id, d.data() as Record<string, unknown>),
        ),
      );
      dispatch(setLiveTrades(mergeLiveTrades(fromQuery, recent)));
    } catch (err) {
      console.warn("[firestoreSyncSession] live trades supplement failed", err);
      if (gen === liveSupplementGen) {
        dispatch(setLiveTrades(liveTradesFromRecent(recent)));
      }
    }
  };

  const scheduleLiveTradesSupplement = (recent: TradeRecord[]) => {
    if (!shouldRefreshLiveTradesSupplement(recent, liveRecentSignature)) {
      return;
    }
    liveRecentSignature = liveTradesRecentSignature(recent);

    if (liveSupplementTimer) {
      clearTimeout(liveSupplementTimer);
    }
    liveSupplementTimer = setTimeout(() => {
      liveSupplementTimer = null;
      void supplementLiveTrades(recent);
    }, LIVE_TRADES_SUPPLEMENT_MS);
  };

  const stateRef = doc(firestore, "bot", "state");
  unsubscribers.push(
    onSnapshot(
      stateRef,
      (snap) => {
        if (snap.exists()) {
          dispatch(setStatus(snap.data() as BotStatus));
          dispatch(setConnected(true));
        }
      },
      () => dispatch(setConnected(false)),
    ),
  );

  const riskRef = doc(firestore, "bot", "risk");
  unsubscribers.push(
    onSnapshot(
      riskRef,
      (snap) => {
        if (snap.exists()) {
          const risk = coerceRiskStatus(
            snap.data() as Record<string, unknown>,
          );
          lastRiskRef.current = risk;
          dispatch(setRisk(risk));
        } else if (lastRiskRef.current) {
          dispatch(setRisk(lastRiskRef.current));
        }
      },
      (err) => {
        console.warn("[firestoreSyncSession] bot/risk listener error", err);
      },
    ),
  );

  const configRef = doc(firestore, "bot", "config");
  unsubscribers.push(
    onSnapshot(configRef, (snap) => {
      if (snap.exists()) {
        dispatch(setConfig(snap.data() as RuntimeConfig));
      }
    }),
  );

  const aiModelRef = doc(firestore, "bot", "aiModel");
  unsubscribers.push(
    onSnapshot(aiModelRef, (snap) => {
      if (snap.exists()) {
        dispatch(setAiModel(snap.data() as AiModelStatus));
      }
    }),
  );

  const tradesQuery = query(
    collection(firestore, "trades"),
    orderBy("createdAt", "desc"),
    limit(RECENT_TRADES_LISTENER_LIMIT),
  );
  unsubscribers.push(
    subscribeCollectionQuery("trades", "recentByCreatedAt", (onNext) =>
      onSnapshot(tradesQuery, onNext),
    (snap) => {
      const trades = filterTrackedTrades(
        snap.docs.map((d) =>
          tradeFromDoc(d.id, d.data() as Record<string, unknown>),
        ),
      );
      dispatch(setRecentTrades(trades));
      dispatch(setLiveTrades(liveTradesFromRecent(trades)));
      scheduleLiveTradesSupplement(trades);
    }),
  );

  const positionsQuery = collection(firestore, "positions");
  unsubscribers.push(
    subscribeCollectionQuery("positions", "allDocuments", (onNext) =>
      onSnapshot(positionsQuery, onNext),
    (snap) => {
      const positions = snap.docs.map((d) => {
        const data = d.data() as OpenPosition;
        return { ...data, ticker: data.ticker || d.id };
      });
      dispatch(setPositions(positions));
    }),
  );

  const signalsRef = doc(firestore, "bot", "signals");
  unsubscribers.push(
    onSnapshot(signalsRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data() as {
          signals: Signal[];
          scannedMarkets: ScannedMarket[];
        };
        dispatch(
          setSignalsAndScanned({
            signals: data.signals ?? [],
            scannedMarkets: data.scannedMarkets ?? [],
          }),
        );
      }
    }),
  );

  const alertsQuery = query(
    collection(firestore, "alerts"),
    orderBy("timestamp", "desc"),
    limit(200),
  );
  unsubscribers.push(
    subscribeCollectionQuery("alerts", "recentByTimestamp", (onNext) =>
      onSnapshot(alertsQuery, onNext),
    (snap) => {
      const alerts = snap.docs.map((d) => d.data() as Alert);
      dispatch(setAlerts(alerts));
    }),
  );

  return () => {
    liveSupplementGen += 1;
    if (liveSupplementTimer) {
      clearTimeout(liveSupplementTimer);
      liveSupplementTimer = null;
    }
    liveRecentSignature = null;
    unsubscribers.forEach((unsub) => unsub());
  };
}

/** Test-only: reset singleton between cases. */
export function resetFirestoreSyncSessionForTests(): void {
  sessionCleanup?.();
  sessionCleanup = null;
  sessionRefCount = 0;
  activeCollectionListeners.clear();
}

import { useEffect, useRef } from "react";
import { useDispatch } from "react-redux";
import {
  doc,
  collection,
  onSnapshot,
  query,
  orderBy,
  limit,
  where,
  getDocs,
} from "firebase/firestore";
import { firestore } from "../utils/firebase";
import type {
  BotStatus,
  RiskStatus,
  RuntimeConfig,
  AiModelStatus,
  TradeRecord,
  OpenPosition,
  Signal,
  ScannedMarket,
  Alert,
} from "../utils/types";
import { coerceRiskStatus } from "../utils/coerceRiskStatus";
import {
  liveTradesFromRecent,
  mergeLiveTrades,
} from "../utils/mergeLiveTrades";
import {
  setStatus,
  setRisk,
  setConfig,
  setAiModel,
  setConnected,
} from "../store/botSlice";
import {
  RECENT_TRADES_LISTENER_LIMIT,
  setRecentTrades,
  setLiveTrades,
} from "../store/tradesSlice";
import { setPositions } from "../store/positionsSlice";
import { setSignalsAndScanned } from "../store/signalsSlice";
import { setAlerts } from "../store/alertsSlice";
import { filterTrackedTrades } from "../utils/tradeFilters";
import { useAutoRefreshFullHistoryTrades } from "./useAutoRefreshFullHistoryTrades";

function tradeFromDoc(
  id: string,
  data: Record<string, unknown>,
): TradeRecord {
  return { ...data, id } as TradeRecord;
}

const LIVE_TRADES_SUPPLEMENT_MS = 400;

const liveTradesByStatusQuery = query(
  collection(firestore, "trades"),
  where("status", "in", ["open", "partial", "pending"]),
);

export function useFirestoreSync() {
  useAutoRefreshFullHistoryTrades();
  const dispatch = useDispatch();
  const lastRiskRef = useRef<RiskStatus | null>(null);
  const liveSupplementTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const liveSupplementGenRef = useRef(0);

  useEffect(() => {
    const unsubscribers: (() => void)[] = [];

    const supplementLiveTrades = async (recent: TradeRecord[]) => {
      const gen = ++liveSupplementGenRef.current;
      try {
        const snap = await getDocs(liveTradesByStatusQuery);
        if (gen !== liveSupplementGenRef.current) return;
        const fromQuery = filterTrackedTrades(
          snap.docs.map((d) =>
            tradeFromDoc(d.id, d.data() as Record<string, unknown>),
          ),
        );
        dispatch(setLiveTrades(mergeLiveTrades(fromQuery, recent)));
      } catch (err) {
        console.warn("[useFirestoreSync] live trades supplement failed", err);
        if (gen === liveSupplementGenRef.current) {
          dispatch(setLiveTrades(liveTradesFromRecent(recent)));
        }
      }
    };

    const scheduleLiveTradesSupplement = (recent: TradeRecord[]) => {
      if (liveSupplementTimerRef.current) {
        clearTimeout(liveSupplementTimerRef.current);
      }
      liveSupplementTimerRef.current = setTimeout(() => {
        liveSupplementTimerRef.current = null;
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
          console.warn("[useFirestoreSync] bot/risk listener error", err);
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
      onSnapshot(tradesQuery, (snap) => {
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
      onSnapshot(positionsQuery, (snap) => {
        const positions = snap.docs.map((d) => d.data() as OpenPosition);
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
      onSnapshot(alertsQuery, (snap) => {
        const alerts = snap.docs.map((d) => d.data() as Alert);
        dispatch(setAlerts(alerts));
      }),
    );

    return () => {
      liveSupplementGenRef.current += 1;
      if (liveSupplementTimerRef.current) {
        clearTimeout(liveSupplementTimerRef.current);
        liveSupplementTimerRef.current = null;
      }
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [dispatch]);
}

import * as admin from "firebase-admin";
import type {
  PersistedState,
  RiskStatus,
  TradeRecord,
  OpenPosition,
  Alert,
  Signal,
  ScannedMarket,
  PriceSnapshot,
  RuntimeConfig,
} from "./types";

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();

export { db };

const botStateRef = () => db.collection("bot").doc("state");
const botRiskRef = () => db.collection("bot").doc("risk");
const botConfigRef = () => db.collection("bot").doc("config");
const botSignalsRef = () => db.collection("bot").doc("signals");
const tradesCol = () => db.collection("trades");
const positionsCol = () => db.collection("positions");
const alertsCol = () => db.collection("alerts");
const priceHistoryCol = () => db.collection("priceHistory");

const DEFAULT_STATE: PersistedState = {
  paused: false,
  dailyNetRealizedPnl: 0,
  lastResetDate: new Date().toISOString().slice(0, 10),
  paperBalance: null,
  enabledStrategies: ["custom"],
  scanCount: 0,
  lastScanAt: null,
  startedAt: new Date().toISOString(),
};

// ── Bot State ──

export async function loadState(): Promise<PersistedState> {
  const snap = await botStateRef().get();
  if (!snap.exists) {
    await botStateRef().set(DEFAULT_STATE);
    return { ...DEFAULT_STATE };
  }
  return snap.data() as PersistedState;
}

export async function saveState(state: PersistedState): Promise<void> {
  await botStateRef().set(state, { merge: true });
}

// ── Risk ──

export async function saveRisk(risk: RiskStatus): Promise<void> {
  await botRiskRef().set(risk);
}

// ── Config ──

export async function saveConfig(cfg: RuntimeConfig): Promise<void> {
  await botConfigRef().set(cfg);
}

// ── Signals + Scanned Markets ──

export async function saveSignalsAndScanned(
  signals: Signal[],
  scannedMarkets: ScannedMarket[],
): Promise<void> {
  await botSignalsRef().set({ signals, scannedMarkets });
}

// ── Trades ──

export async function loadTrades(): Promise<TradeRecord[]> {
  const snap = await tradesCol().orderBy("createdAt", "desc").get();
  return snap.docs.map((d) => d.data() as TradeRecord);
}

export async function saveTrade(trade: TradeRecord): Promise<void> {
  await tradesCol().doc(trade.id).set(trade);
}

export async function updateTrade(
  id: string,
  updates: Partial<TradeRecord>,
): Promise<void> {
  await tradesCol().doc(id).update(updates);
}

export async function deleteAllTrades(): Promise<void> {
  const snap = await tradesCol().get();
  const batch = db.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

// ── Positions ──

export async function loadPositions(): Promise<OpenPosition[]> {
  const snap = await positionsCol().get();
  return snap.docs.map((d) => d.data() as OpenPosition);
}

export async function savePosition(pos: OpenPosition): Promise<void> {
  await positionsCol().doc(pos.ticker).set(pos);
}

export async function deletePosition(ticker: string): Promise<void> {
  await positionsCol().doc(ticker).delete();
}

export async function deleteAllPositions(): Promise<void> {
  const snap = await positionsCol().get();
  const batch = db.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

// ── Alerts ──

export async function addAlert(alert: Alert): Promise<void> {
  await alertsCol().doc(alert.id).set(alert);
}

export async function addAlerts(alerts: Alert[]): Promise<void> {
  if (alerts.length === 0) return;
  const batch = db.batch();
  for (const a of alerts) {
    batch.set(alertsCol().doc(a.id), a);
  }
  await batch.commit();
}

export async function deleteAllAlerts(): Promise<void> {
  const snap = await alertsCol().get();
  const batch = db.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

// ── Price History ──

const MAX_SNAPSHOTS = 20;

export async function loadPriceHistory(
  ticker: string,
): Promise<PriceSnapshot[]> {
  const snap = await priceHistoryCol().doc(ticker).get();
  if (!snap.exists) return [];
  const data = snap.data() as { snapshots: PriceSnapshot[] };
  return data.snapshots ?? [];
}

export async function savePriceHistory(
  ticker: string,
  snapshots: PriceSnapshot[],
): Promise<void> {
  const trimmed =
    snapshots.length > MAX_SNAPSHOTS
      ? snapshots.slice(snapshots.length - MAX_SNAPSHOTS)
      : snapshots;
  await priceHistoryCol().doc(ticker).set({ snapshots: trimmed });
}

export async function loadPeakRoi(ticker: string): Promise<number | null> {
  const snap = await priceHistoryCol().doc(ticker).get();
  if (!snap.exists) return null;
  const data = snap.data() as { peakRoiPct?: number };
  return data.peakRoiPct ?? null;
}

export async function savePeakRoi(
  ticker: string,
  peakRoiPct: number,
): Promise<void> {
  await priceHistoryCol().doc(ticker).set({ peakRoiPct }, { merge: true });
}

export async function deletePeakRoi(ticker: string): Promise<void> {
  await priceHistoryCol()
    .doc(ticker)
    .update({
      peakRoiPct: admin.firestore.FieldValue.delete(),
    });
}

const EASTERN_TZ = "America/New_York";

function easternCalendarParts(ms: number): {
  year: number;
  monthIndex: number;
  day: number;
} {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: EASTERN_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = fmt.formatToParts(new Date(ms));
  return {
    year: +parts.find((p) => p.type === "year")!.value,
    monthIndex: +parts.find((p) => p.type === "month")!.value - 1,
    day: +parts.find((p) => p.type === "day")!.value,
  };
}

/** Start (inclusive) and end (exclusive) of the America/New_York calendar day containing `nowMs`. */
function easternDayBoundsMs(nowMs: number): { start: number; end: number } {
  const cal = easternCalendarParts(nowMs);
  const searchStart = nowMs - 26 * 3600000;
  const searchEnd = nowMs + 26 * 3600000;
  let start: number | undefined;
  for (let t = searchStart; t <= searchEnd; t += 60_000) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: EASTERN_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(t));
    const y = +parts.find((p) => p.type === "year")!.value;
    const mo = +parts.find((p) => p.type === "month")!.value - 1;
    const d = +parts.find((p) => p.type === "day")!.value;
    const h = +parts.find((p) => p.type === "hour")!.value;
    const min = +parts.find((p) => p.type === "minute")!.value;
    if (
      y === cal.year &&
      mo === cal.monthIndex &&
      d === cal.day &&
      h === 0 &&
      min === 0
    ) {
      start = t;
      break;
    }
  }
  if (start === undefined) {
    const d = new Date(nowMs);
    const s = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return { start: s, end: s + 86_400_000 };
  }
  let end = start;
  for (;;) {
    end += 60_000;
    const p = easternCalendarParts(end);
    if (
      p.year !== cal.year ||
      p.monthIndex !== cal.monthIndex ||
      p.day !== cal.day
    ) {
      break;
    }
  }
  return { start, end };
}

/**
 * Drops snapshot rows whose `timestamp` is not on the current America/New_York calendar day.
 * Other fields on the same doc (e.g. `peakRoiPct`) are preserved via merge writes.
 */
export async function prunePriceHistoryToEasternToday(): Promise<{
  documentsProcessed: number;
  documentsUpdated: number;
  snapshotsRemoved: number;
}> {
  const { start, end } = easternDayBoundsMs(Date.now());
  const snap = await priceHistoryCol().get();

  let documentsProcessed = 0;
  let documentsUpdated = 0;
  let snapshotsRemoved = 0;

  let batch = db.batch();
  let batchOps = 0;

  const commitBatch = async (): Promise<void> => {
    if (batchOps === 0) return;
    await batch.commit();
    batch = db.batch();
    batchOps = 0;
  };

  for (const doc of snap.docs) {
    documentsProcessed++;
    const data = doc.data() as { snapshots?: PriceSnapshot[] };
    const snapshots = Array.isArray(data.snapshots) ? data.snapshots : [];
    const kept = snapshots.filter(
      (s) =>
        typeof s.timestamp === "number" &&
        s.timestamp >= start &&
        s.timestamp < end,
    );
    if (kept.length === snapshots.length) continue;

    snapshotsRemoved += snapshots.length - kept.length;
    documentsUpdated++;
    batch.set(doc.ref, { snapshots: kept }, { merge: true });
    batchOps++;
    if (batchOps >= 500) await commitBatch();
  }

  await commitBatch();

  return { documentsProcessed, documentsUpdated, snapshotsRemoved };
}

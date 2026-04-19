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
const botConfigOverridesRef = () => db.collection("bot").doc("configOverrides");
const botConfigOverridesByMarketRef = () =>
  db.collection("bot").doc("configOverridesByMarket");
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
  lossStreakResumeAfterMs: 0,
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

/** Partial update (e.g. `paperTrade` right after `toggle_paper` so the dashboard stays in sync). */
export async function mergeBotConfig(
  partial: Partial<RuntimeConfig>,
): Promise<void> {
  await botConfigRef().set(partial, { merge: true });
}

// ── Config Overrides ──

export interface RiskOverrides {
  maxPositionSize?: number;
  maxOpenPositions?: number;
  dailyLossLimit?: number;
  totalCapitalLimit?: number;
  /** Pause when this many losing settled trades occur within the window (global). */
  lossStreakPauseEnabled?: boolean;
  lossStreakMinLosses?: number;
  lossStreakWindowMinutes?: number;
  lossStreakMaxLossAmount?: number;
  /** Hours until auto-resume after loss-streak pause (0 = off). Global only. */
  lossStreakAutoResumeAfterHours?: number;
  minCloseHours?: number;
  shortTermMaxCloseHours?: number;
  shortTermMinCloseMinutes?: number;
  minMinutesAfterOpen?: number;
  minMinutesBeforeClose?: number;
  maxMinutesToClose?: number;
  disabledEntryHoursEt?: number[];
  entryHoursStrictModeEnabled?: boolean;
  entryHoursStrictMinStrikeDistancePct?: number;
  minStrikeDistancePct?: number;
  /** When true, strike-distance gate uses max(minStrikeDistancePct, ATR mult × ATR%). */
  autoStrikeDistance?: boolean;
  autoStrikeDistanceAtrMultiple?: number;
  maxSpread?: number;
  /** When > 0, directional leg spread gate replaces combined `maxSpread` for entries. */
  maxDirectionalSpread?: number;
  minDisplacement?: number;
  /** Minimum up/down strength (0–1) from implied YES trend to allow entry. */
  minTrendStrength?: number;
  topUpEnabled?: boolean;
  topUpMinSpotVsStrikePct?: number;
  /** UI: seconds; engine uses ms */
  topUpCooldownSec?: number;
  topUpMinCyclesSinceOpen?: number;
  /** UI: minutes; engine uses ms */
  topUpMinMinutesSinceFirstOpen?: number;
  topUpMaxCount?: number;
  topUpEdgeMultiplier?: number;
  topUpTrendMultiplier?: number;
  topUpMaxMinutesToClose?: number;
  earlyTakeProfitEnabled?: boolean;
  earlyTakeProfitPrice?: number;
  earlyTakeProfitMinMinutesLeft?: number;
  earlyTakeProfitMaxSpotDistancePct?: number;
  earlyCutLossEnabled?: boolean;
  earlyCutLossPrice?: number;
  earlyCutLossMinMinutesLeft?: number;
  exitMonitorEnabled?: boolean;
  stopLossPct?: number;
  stopLossSpotProximityPct?: number;
  cryptoEventPrefixes?: string[];
  highEdgeDeferEnabled?: boolean;
  highEdgeDeferMinEdgePct?: number;
  highEdgeDeferMaxMarketAgeMinutes?: number;
  highEdgeDeferMinSpread?: number;
  highEdgeDeferThinHistoryExtraSnapshots?: number;
  positionSizingMode?: "edge" | "trend_spread";
  positionSizingTrendWeight?: number;
  positionSizingSpreadRef?: number;
  /** Directional: chosen leg implied ask lower bound (`MOMENTUM_MIN_ENTRY_IMPLIED_ASK`). */
  minEntryImpliedAsk?: number;
  /** Directional: chosen leg implied ask upper bound (`MOMENTUM_MAX_ENTRY_IMPLIED_ASK`). */
  maxEntryImpliedAsk?: number;
  /** Cheap-entry band upper bound; 0 = off (`MOMENTUM_CHEAP_ENTRY_MAX_IMPLIED_ASK`). */
  cheapEntryMaxImpliedAsk?: number;
  cheapEntryMinEdgeMultiplier?: number;
  cheapEntryMinTrendStrengthMultiplier?: number;
}

export type MarketScope =
  | "KXBTC"
  | "KXETH"
  | "KXSOL"
  | "KXXRP"
  | "KXDOGE"
  | "KXBNB"
  | "KXHYPE";
export type RiskOverridesByMarket = Partial<Record<MarketScope, RiskOverrides>>;

export async function loadConfigOverrides(): Promise<RiskOverrides> {
  const snap = await botConfigOverridesRef().get();
  return snap.exists ? (snap.data() as RiskOverrides) : {};
}

export async function saveConfigOverrides(
  overrides: RiskOverrides,
): Promise<void> {
  // Dashboard sends partial global updates; merge to avoid wiping unrelated keys.
  await botConfigOverridesRef().set(overrides, { merge: true });
}

export async function loadConfigOverridesByMarket(): Promise<RiskOverridesByMarket> {
  const snap = await botConfigOverridesByMarketRef().get();
  return snap.exists ? (snap.data() as RiskOverridesByMarket) : {};
}

export async function saveConfigOverridesForMarket(
  market: MarketScope,
  overrides: RiskOverrides,
): Promise<void> {
  await botConfigOverridesByMarketRef().set({ [market]: overrides }, { merge: true });
}

// ── Signals + Scanned Markets ──

export async function saveSignalsAndScanned(
  signals: Signal[],
  scannedMarkets: ScannedMarket[],
): Promise<void> {
  await botSignalsRef().set({ signals, scannedMarkets });
}

// ── Trades ──

/** Cap per cycle for `status === settled` + `pnl == null` backfill reads (see `loadTradesForTradingCycle`). */
export const TRADING_CYCLE_NULL_PNL_BACKFILL_LIMIT = 300;

function tradeFromDoc(
  d: admin.firestore.QueryDocumentSnapshot,
): TradeRecord {
  const data = d.data() as TradeRecord;
  return { ...data, id: data.id ?? d.id };
}

/**
 * Bounded reads for `runTradingCycle`: open/partial, settled with `settledAt` in range,
 * plus a limited slice of settled trades missing P&L for backfill. Not a full history
 * scan — use `loadTrades` for reconcile / offline tools.
 */
export async function loadTradesForTradingCycle(
  sinceIso: string,
): Promise<TradeRecord[]> {
  const [openSnap, settledSnap, nullPnlSnap] = await Promise.all([
    tradesCol().where("status", "in", ["open", "partial"]).get(),
    tradesCol()
      .where("status", "==", "settled")
      .where("settledAt", ">=", sinceIso)
      .orderBy("settledAt", "desc")
      .get(),
    tradesCol()
      .where("status", "==", "settled")
      .where("pnl", "==", null)
      .limit(TRADING_CYCLE_NULL_PNL_BACKFILL_LIMIT)
      .get(),
  ]);

  const map = new Map<string, TradeRecord>();
  for (const d of settledSnap.docs) {
    map.set(d.id, tradeFromDoc(d));
  }
  for (const d of openSnap.docs) {
    map.set(d.id, tradeFromDoc(d));
  }
  for (const d of nullPnlSnap.docs) {
    map.set(d.id, tradeFromDoc(d));
  }

  return [...map.values()];
}

export async function loadTrades(): Promise<TradeRecord[]> {
  const snap = await tradesCol().orderBy("createdAt", "desc").get();
  return snap.docs.map((d) => d.data() as TradeRecord);
}

export async function saveTrade(trade: TradeRecord): Promise<void> {
  await tradesCol().doc(trade.id).set(trade);
}

/**
 * Saves a trade only if no other trade already references the same Kalshi order id
 * on yes or no. Uses a transaction so this stays correct under concurrent bot saves
 * and Kalshi app import (same fill, two writers).
 */
export async function saveTradeIfOrderIdUnused(
  trade: TradeRecord,
): Promise<"saved" | "skipped"> {
  const oids = [trade.yesOrderId, trade.noOrderId]
    .map((x) => (x ?? "").trim())
    .filter(Boolean);
  if (oids.length === 0) {
    await saveTrade(trade);
    return "saved";
  }
  return db.runTransaction(async (tx) => {
    for (const oid of oids) {
      const [yesSnap, noSnap] = await Promise.all([
        tx.get(tradesCol().where("yesOrderId", "==", oid).limit(1)),
        tx.get(tradesCol().where("noOrderId", "==", oid).limit(1)),
      ]);
      if (!yesSnap.empty || !noSnap.empty) return "skipped";
    }
    tx.set(tradesCol().doc(trade.id), trade);
    return "saved";
  });
}

export async function updateTrade(
  id: string,
  updates: Partial<TradeRecord>,
): Promise<void> {
  await tradesCol().doc(id).update(updates);
}

export async function deleteAllTrades(): Promise<void> {
  const snap = await tradesCol().get();
  const docs = snap.docs;
  const chunk = 450;
  for (let i = 0; i < docs.length; i += chunk) {
    const batch = db.batch();
    for (const d of docs.slice(i, i + chunk)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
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
  const docs = snap.docs;
  const chunk = 450;
  for (let i = 0; i < docs.length; i += chunk) {
    const batch = db.batch();
    for (const d of docs.slice(i, i + chunk)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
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
  const docs = snap.docs;
  const chunk = 450;
  for (let i = 0; i < docs.length; i += chunk) {
    const batch = db.batch();
    for (const d of docs.slice(i, i + chunk)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

/** Normalize Firestore-like timestamp values (Timestamp, ISO string, or epoch ms). */
function firestoreTimestampMs(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  }
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    if (typeof o.toMillis === "function") {
      const ms = (o.toMillis as () => number)();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof o.seconds === "number") {
      const nanos = typeof o.nanoseconds === "number" ? o.nanoseconds : 0;
      return o.seconds * 1000 + Math.floor(nanos / 1e6);
    }
    if (typeof o._seconds === "number") {
      const nanos =
        typeof o._nanoseconds === "number" ? o._nanoseconds : 0;
      return o._seconds * 1000 + Math.floor(nanos / 1e6);
    }
  }
  return null;
}

// ── Price History ──

const MAX_SNAPSHOTS = 20;

/** One Firestore read for both snapshots and trailing-stop peak (same document). */
export async function loadPriceHistoryDoc(ticker: string): Promise<{
  snapshots: PriceSnapshot[];
  peakRoiPct: number | null;
}> {
  const snap = await priceHistoryCol().doc(ticker).get();
  if (!snap.exists) return { snapshots: [], peakRoiPct: null };
  const data = snap.data() as {
    snapshots?: unknown[];
    peakRoiPct?: unknown;
  };
  const raw = Array.isArray(data.snapshots) ? data.snapshots : [];
  const out: PriceSnapshot[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const n = normalizeSnapshotRow(row as Record<string, unknown>);
    if (n) out.push(n);
  }
  const peakRoiPct =
    typeof data.peakRoiPct === "number" && Number.isFinite(data.peakRoiPct)
      ? data.peakRoiPct
      : null;
  return { snapshots: out, peakRoiPct };
}

export async function loadPriceHistory(
  ticker: string,
): Promise<PriceSnapshot[]> {
  return (await loadPriceHistoryDoc(ticker)).snapshots;
}

export async function savePriceHistory(
  ticker: string,
  snapshots: PriceSnapshot[],
): Promise<void> {
  const trimmed =
    snapshots.length > MAX_SNAPSHOTS
      ? snapshots.slice(snapshots.length - MAX_SNAPSHOTS)
      : snapshots;
  await priceHistoryCol()
    .doc(ticker)
    .set({ snapshots: trimmed }, { merge: true });
}

export async function loadPeakRoi(ticker: string): Promise<number | null> {
  return (await loadPriceHistoryDoc(ticker)).peakRoiPct;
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
    .set({ peakRoiPct: admin.firestore.FieldValue.delete() }, { merge: true });
}

/** Remove trailing-stop peak from all tickers (e.g. after paper reset). */
export async function clearPeakRoiFromAllPriceHistory(): Promise<void> {
  const snap = await priceHistoryCol().get();
  const chunk = 450;
  for (let i = 0; i < snap.docs.length; i += chunk) {
    const batch = db.batch();
    let ops = 0;
    for (const d of snap.docs.slice(i, i + chunk)) {
      const data = d.data();
      if (data && typeof (data as { peakRoiPct?: unknown }).peakRoiPct === "number") {
        batch.set(d.ref, { peakRoiPct: admin.firestore.FieldValue.delete() }, { merge: true });
        ops++;
      }
    }
    if (ops > 0) await batch.commit();
  }
}

const EASTERN_TZ = "America/New_York";

/**
 * Normalize snapshot `timestamp` from Firestore (number ms, ISO string, or Timestamp-like).
 */
function snapshotTimestampMs(raw: unknown): number | null {
  return firestoreTimestampMs(raw);
}

/** Coerce loaded snapshot row to numeric `timestamp` for strategy code. */
function normalizeSnapshotRow(
  row: Record<string, unknown>,
): PriceSnapshot | null {
  const ms = snapshotTimestampMs(row["timestamp"]);
  if (ms === null) return null;
  const bestYesBid = row["bestYesBid"];
  const bestNoBid = row["bestNoBid"];
  const impliedYesAsk = row["impliedYesAsk"];
  const impliedNoAsk = row["impliedNoAsk"];
  if (
    typeof bestYesBid !== "number" ||
    typeof bestNoBid !== "number" ||
    typeof impliedYesAsk !== "number" ||
    typeof impliedNoAsk !== "number"
  ) {
    return null;
  }
  return {
    bestYesBid,
    bestNoBid,
    impliedYesAsk,
    impliedNoAsk,
    timestamp: ms,
  };
}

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
 * Drops snapshot rows whose time is not on the current America/New_York calendar day.
 * Accepts `timestamp` as number (ms), ISO string, or Firestore Timestamp.
 * Deletes the document when no snapshots remain (clears stale tickers like settled markets).
 * Rows are rewritten with numeric `timestamp` for consistency.
 */
export async function prunePriceHistoryToEasternToday(): Promise<{
  documentsProcessed: number;
  documentsUpdated: number;
  documentsDeleted: number;
  snapshotsRemoved: number;
}> {
  const { start, end } = easternDayBoundsMs(Date.now());
  const snap = await priceHistoryCol().get();

  let documentsProcessed = 0;
  let documentsUpdated = 0;
  let documentsDeleted = 0;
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
    const data = doc.data() as { snapshots?: unknown[] };
    const snapshots = Array.isArray(data.snapshots) ? data.snapshots : [];

    const kept: PriceSnapshot[] = [];
    for (const row of snapshots) {
      if (!row || typeof row !== "object") {
        snapshotsRemoved++;
        continue;
      }
      const normalized = normalizeSnapshotRow(row as Record<string, unknown>);
      if (normalized === null) {
        snapshotsRemoved++;
        continue;
      }
      if (normalized.timestamp >= start && normalized.timestamp < end) {
        kept.push(normalized);
      } else {
        snapshotsRemoved++;
      }
    }

    const alreadyCleanNumericToday =
      kept.length === snapshots.length &&
      snapshots.length > 0 &&
      snapshots.every((row) => {
        if (!row || typeof row !== "object") return false;
        const ts = (row as Record<string, unknown>)["timestamp"];
        return (
          typeof ts === "number" &&
          ts >= start &&
          ts < end
        );
      });

    if (alreadyCleanNumericToday) continue;

    if (kept.length === 0) {
      documentsDeleted++;
      batch.delete(doc.ref);
      batchOps++;
      if (batchOps >= 500) await commitBatch();
      continue;
    }

    documentsUpdated++;
    batch.set(doc.ref, { snapshots: kept }, { merge: true });
    batchOps++;
    if (batchOps >= 500) await commitBatch();
  }

  await commitBatch();

  return {
    documentsProcessed,
    documentsUpdated,
    documentsDeleted,
    snapshotsRemoved,
  };
}

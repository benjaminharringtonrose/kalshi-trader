import * as admin from "firebase-admin";
import { ensureAdminApp } from "../utils/firebase-admin-init";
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
  AiModelStatus,
  AiModelRunSummary,
  RiskOverrides,
  MarketScope,
  RiskOverridesByMarket,
} from "../types";
import {
  ENTRY_GUARD_OVERRIDE_FIELD_NAMES,
  POSITION_SIZING_OVERRIDE_FIELD_NAMES,
  RSI_EXHAUSTION_GATE_OVERRIDE_FIELD_NAMES,
} from "../types/risk-overrides";
import { etDayPrefix } from "../utils/pnl";
import { isExternalTrade, isTrackedTrade } from "../utils/trade-filters";

export type { RiskOverrides, MarketScope, RiskOverridesByMarket };

ensureAdminApp();

const db = admin.firestore();

export { db };

const FieldValue = admin.firestore.FieldValue;

const botStateRef = () => db.collection("bot").doc("state");
const botRiskRef = () => db.collection("bot").doc("risk");
const botConfigRef = () => db.collection("bot").doc("config");
const botConfigOverridesRef = () => db.collection("bot").doc("configOverrides");
const botConfigOverridesByMarketRef = () =>
  db.collection("bot").doc("configOverridesByMarket");
const botKnownKalshiOrderIdsRef = () =>
  db.collection("bot").doc("knownKalshiOrderIds");
const botSignalsRef = () => db.collection("bot").doc("signals");
const botAiModelRef = () => db.collection("bot").doc("aiModel");
const aiModelRunsCol = () => db.collection("modelTrainingRuns");
const tradesCol = () => db.collection("trades");
const positionsCol = () => db.collection("positions");
const alertsCol = () => db.collection("alerts");
const priceHistoryCol = () => db.collection("priceHistory");

const DEFAULT_STATE: PersistedState = {
  paused: false,
  dailyNetRealizedPnl: 0,
  lastResetDate: "",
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
    const initial = { ...DEFAULT_STATE, lastResetDate: etDayPrefix() };
    await botStateRef().set(initial);
    return { ...initial };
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

export async function mergeBotRisk(
  partial: Partial<RiskStatus>,
): Promise<void> {
  await botRiskRef().set(partial, { merge: true });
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

/** Drops legacy global scoped-only keys; those knobs live only in `configOverridesByMarket`. */
export async function removeGlobalConfigOverridesEntryGuardFields(): Promise<void> {
  const dels: Record<string, ReturnType<typeof FieldValue.delete>> = {};
  for (const k of [
    ...ENTRY_GUARD_OVERRIDE_FIELD_NAMES,
    ...POSITION_SIZING_OVERRIDE_FIELD_NAMES,
  ]) {
    dels[k] = FieldValue.delete();
  }
  await botConfigOverridesRef().set(dels, { merge: true });
}

export async function loadConfigOverridesByMarket(): Promise<RiskOverridesByMarket> {
  const snap = await botConfigOverridesByMarketRef().get();
  return snap.exists ? (snap.data() as RiskOverridesByMarket) : {};
}

function stripGlobalOnlyFromMarketOverrides(
  overrides: RiskOverrides,
): RiskOverrides {
  const o = { ...overrides } as Record<string, unknown>;
  for (const k of RSI_EXHAUSTION_GATE_OVERRIDE_FIELD_NAMES) {
    delete o[k];
  }
  return o as RiskOverrides;
}

/** Drops legacy per-market `rsiExhaustionMaxEntry15mYes` (now global-only). */
export async function removePerMarketRsiExhaustionMaxEntry15mYes(): Promise<void> {
  const snap = await botConfigOverridesByMarketRef().get();
  if (!snap.exists) return;
  const data = snap.data() as RiskOverridesByMarket;
  const patch: Record<
    string,
    Record<string, ReturnType<typeof FieldValue.delete>>
  > = {};
  for (const [market, ov] of Object.entries(data)) {
    if (
      ov &&
      typeof ov === "object" &&
      "rsiExhaustionMaxEntry15mYes" in ov &&
      ov.rsiExhaustionMaxEntry15mYes !== undefined
    ) {
      patch[market] = { rsiExhaustionMaxEntry15mYes: FieldValue.delete() };
    }
  }
  if (Object.keys(patch).length > 0) {
    await botConfigOverridesByMarketRef().set(patch, { merge: true });
  }
}

export async function saveConfigOverridesForMarket(
  market: MarketScope,
  overrides: RiskOverrides,
): Promise<void> {
  const sanitized = stripGlobalOnlyFromMarketOverrides(overrides);
  await botConfigOverridesByMarketRef().set(
    { [market]: sanitized },
    { merge: true },
  );
}

// ── Signals + Scanned Markets ──

export async function saveSignalsAndScanned(
  signals: Signal[],
  scannedMarkets: ScannedMarket[],
): Promise<void> {
  await botSignalsRef().set({ signals, scannedMarkets });
}

// ── AI Model ──

/** Firestore rejects document fields whose value is `undefined`. */
export function stripUndefinedForFirestore<T>(value: T): T {
  if (value === undefined) {
    return value;
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedForFirestore(item)) as T;
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (val === undefined) continue;
    out[key] = stripUndefinedForFirestore(val);
  }
  return out as T;
}

export async function saveAiModelStatus(status: AiModelStatus): Promise<void> {
  await botAiModelRef().set(stripUndefinedForFirestore(status), {
    merge: true,
  });
}

export async function loadAiModelStatus(): Promise<AiModelStatus | null> {
  const snap = await botAiModelRef().get();
  if (!snap.exists) return null;
  return snap.data() as AiModelStatus;
}

export async function addAiModelRun(run: AiModelRunSummary): Promise<void> {
  await aiModelRunsCol().doc(run.runId).set(stripUndefinedForFirestore(run));
}

// ── Trades ──

/** Cap per cycle for `status === settled` + `pnl == null` backfill reads (see `loadTradesForTradingCycle`). */
export const TRADING_CYCLE_NULL_PNL_BACKFILL_LIMIT = 300;

function tradeFromDoc(d: admin.firestore.QueryDocumentSnapshot): TradeRecord {
  const data = d.data() as TradeRecord;
  return { ...data, id: data.id ?? d.id };
}

/**
 * Bounded reads for `runTradingCycle`: open/partial/pending, settled with `settledAt` in range,
 * plus a limited slice of settled trades missing P&L for backfill. Not a full history
 * scan — use `loadTrades` for reconcile / offline tools.
 */
export async function loadTradesForTradingCycle(
  sinceIso: string,
): Promise<TradeRecord[]> {
  const [openSnap, settledSnap, nullPnlSnap] = await Promise.all([
    tradesCol().where("status", "in", ["open", "partial", "pending"]).get(),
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

  return [...map.values()].filter(isTrackedTrade);
}

export type CycleTradesBundle = {
  /** Risk-window trades (open + recent settled + null-PnL slice). */
  cycleTrades: TradeRecord[];
  /** Chronological GRU prior timesteps (non-external), length ≤ `aiPriorCount`. */
  aiPriorTrades: TradeRecord[];
};

/**
 * One parallel Firestore round-trip for cycle work + AI tail (replaces separate
 * `loadTradesForTradingCycle` + `loadTradeTailForAiSequence` in full-cycle).
 */
export async function loadCycleTradesBundle(
  sinceIso: string,
  aiPriorCount: number,
): Promise<CycleTradesBundle> {
  const prior = Math.max(0, Math.floor(aiPriorCount));
  const [cycleTrades, aiPriorTrades] = await Promise.all([
    loadTradesForTradingCycle(sinceIso),
    prior > 0
      ? loadTradeTailForAiSequence(prior)
      : Promise.resolve([] as TradeRecord[]),
  ]);
  return { cycleTrades, aiPriorTrades };
}

export async function loadTrades(): Promise<TradeRecord[]> {
  const snap = await tradesCol().orderBy("createdAt", "desc").get();
  return snap.docs.map((d) => tradeFromDoc(d));
}

/**
 * Most recent `maxPrior` non-external trades in chronological order (`createdAt` ascending).
 * Used for GRU prior timesteps. Kalshi portfolio imports (`external: true`) are skipped.
 * Prefer this over `loadTradesForTradingCycle`, which only loads a risk-window slice and is
 * usually far shorter than `sequenceLength - 1`.
 */
export async function loadTradeTailForAiSequence(
  maxPrior: number,
): Promise<TradeRecord[]> {
  const n = Math.max(0, Math.floor(maxPrior));
  if (n === 0) return [];

  const collected: TradeRecord[] = [];
  let lastDoc: admin.firestore.QueryDocumentSnapshot | undefined;
  const pageSize = Math.max(n, 64);

  while (collected.length < n) {
    let query = tradesCol().orderBy("createdAt", "desc").limit(pageSize);
    if (lastDoc) {
      query = query.startAfter(lastDoc);
    }
    const snap = await query.get();
    if (snap.empty) break;

    for (const doc of snap.docs) {
      lastDoc = doc;
      const trade = tradeFromDoc(doc);
      if (!isExternalTrade(trade)) {
        collected.push(trade);
        if (collected.length >= n) break;
      }
    }

    if (snap.size < pageSize) break;
  }

  collected.reverse();
  return collected;
}

/**
 * Kalshi app import dedup: `syncKalshiAppTradesFromApi` only needs trades on one ticker
 * for fingerprint checks (same logic as scanning all trades — other tickers never match).
 */
export async function loadTradesForTicker(
  ticker: string,
): Promise<TradeRecord[]> {
  const snap = await tradesCol().where("ticker", "==", ticker).get();
  return snap.docs.map((d) => tradeFromDoc(d));
}

function trimOrderIdsFromTrade(trade: TradeRecord): string[] {
  const y = (trade.yesOrderId ?? "").trim();
  const n = (trade.noOrderId ?? "").trim();
  const out: string[] = [];
  if (y) out.push(y);
  if (n) out.push(n);
  return out;
}

async function mergeKalshiOrderIdsIntoIndex(orderIds: string[]): Promise<void> {
  const uniq = [...new Set(orderIds.map((x) => x.trim()).filter(Boolean))];
  if (uniq.length === 0) return;
  const chunkSize = 100;
  for (let i = 0; i < uniq.length; i += chunkSize) {
    const chunk = uniq.slice(i, i + chunkSize);
    await botKnownKalshiOrderIdsRef().set(
      { orderIds: FieldValue.arrayUnion(...chunk) },
      { merge: true },
    );
  }
}

/**
 * Order ids already linked in Firestore `trades` — maintained incrementally on trade writes
 * so Kalshi app sync avoids a full collection read. First run (or missing doc) backfills
 * from `loadTrades()` once, then stays cheap.
 */
export async function loadKnownKalshiOrderIdsForSync(): Promise<Set<string>> {
  const snap = await botKnownKalshiOrderIdsRef().get();
  if (snap.exists) {
    const data = snap.data();
    const raw = data?.orderIds;
    if (Array.isArray(raw) && raw.length > 0) {
      return new Set(
        raw.filter(
          (x): x is string => typeof x === "string" && x.trim().length > 0,
        ),
      );
    }
    if (data?.backfilledAt != null) {
      return new Set();
    }
  }

  const trades = await loadTrades();
  const collected = new Set<string>();
  for (const t of trades) {
    const y = (t.yesOrderId ?? "").trim();
    const n = (t.noOrderId ?? "").trim();
    if (y) collected.add(y);
    if (n) collected.add(n);
  }
  const arr = [...collected];
  await botKnownKalshiOrderIdsRef().set(
    {
      orderIds: arr,
      backfilledAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  return collected;
}

export async function saveTrade(trade: TradeRecord): Promise<void> {
  await tradesCol().doc(trade.id).set(trade);
  await mergeKalshiOrderIdsIntoIndex(trimOrderIdsFromTrade(trade));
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
  const result = await db.runTransaction(async (tx) => {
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
  if (result === "saved") {
    await mergeKalshiOrderIdsIntoIndex(trimOrderIdsFromTrade(trade));
  }
  return result;
}

export async function updateTrade(
  id: string,
  updates: Partial<TradeRecord>,
): Promise<void> {
  await tradesCol().doc(id).update(updates);
}

const TRADE_BATCH_UPDATE_LIMIT = 450;

/** Batch trade doc updates (chunked under Firestore batch limits). */
export async function updateTradesBatch(
  updates: Array<{ id: string; patch: Partial<TradeRecord> }>,
): Promise<void> {
  if (updates.length === 0) return;
  for (let i = 0; i < updates.length; i += TRADE_BATCH_UPDATE_LIMIT) {
    const batch = db.batch();
    for (const { id, patch } of updates.slice(
      i,
      i + TRADE_BATCH_UPDATE_LIMIT,
    )) {
      batch.update(tradesCol().doc(id), patch);
    }
    await batch.commit();
  }
}

/**
 * Paper reset: archive bot paper trades only (`paperTrade === true`). Live and
 * Kalshi-import rows are left active. Archived docs stay in Firestore for GRU
 * training via `loadTrades()`.
 */
export async function markAllTradesArchived(): Promise<number> {
  const snap = await tradesCol().where("paperTrade", "==", true).get();
  if (snap.empty) return 0;
  const archivedAt = new Date().toISOString();
  const toArchive = snap.docs.filter((d) => {
    const data = d.data() as TradeRecord;
    return data.archived !== true;
  });
  if (toArchive.length === 0) return 0;
  await updateTradesBatch(
    toArchive.map((d) => ({
      id: d.id,
      patch: { archived: true, archivedAt },
    })),
  );
  return toArchive.length;
}

/** Firestore `FieldValue.delete()` for each key — strips persisted AI inference from a trade doc. */
const TRADE_AI_FIELD_DELETES: Record<string, FirebaseFirestore.FieldValue> = {
  aiPredWinProb: FieldValue.delete(),
  aiPredConfidence: FieldValue.delete(),
  aiPredLabel: FieldValue.delete(),
  aiModelVersion: FieldValue.delete(),
  aiPredAt: FieldValue.delete(),
  aiDecisionUsed: FieldValue.delete(),
  aiDecisionMultiplierApplied: FieldValue.delete(),
};

/**
 * Removes AI prediction fields from every document in `trades` (batch updates).
 * Use after deploying a new model so analytics / sequences are not mixed with old predictions.
 */
export async function clearAllTradeAiInferenceFields(): Promise<{
  tradeCount: number;
  batchCommits: number;
}> {
  const snap = await tradesCol().get();
  const docs = snap.docs;
  const chunk = 450;
  let batchCommits = 0;
  for (let i = 0; i < docs.length; i += chunk) {
    const batch = db.batch();
    for (const d of docs.slice(i, i + chunk)) {
      batch.update(d.ref, { ...TRADE_AI_FIELD_DELETES });
    }
    await batch.commit();
    batchCommits++;
  }
  return { tradeCount: docs.length, batchCommits };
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
      const nanos = typeof o._nanoseconds === "number" ? o._nanoseconds : 0;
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
      if (
        data &&
        typeof (data as { peakRoiPct?: unknown }).peakRoiPct === "number"
      ) {
        batch.set(
          d.ref,
          { peakRoiPct: admin.firestore.FieldValue.delete() },
          { merge: true },
        );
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
        return typeof ts === "number" && ts >= start && ts < end;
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

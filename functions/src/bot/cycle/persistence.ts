/**
 * Per-cycle Unit-of-Work persistence.
 *
 * Phase 4: each cycle now collects pending Firestore mutations on a
 * `CyclePersistence` instead of issuing them one at a time across the cycle.
 * `flush(state)` runs all queued writes in a single round-trip burst:
 *
 *   - One `updateTradesBatch` for all queued trade patches.
 *   - `savePosition` calls in parallel.
 *   - `deletePosition` calls in parallel.
 *   - At most one `saveState(state)` if anything dirtied the cycle state.
 *
 * Why a UoW at all: settlement bursts, exit cascades, and title backfill used
 * to issue N+1 trade writes plus a `saveState` per mutation. Bundling them
 * collapses the per-cycle Firestore round-trips into roughly four batches.
 */
import {
  deletePosition,
  saveState,
  savePosition,
  saveTrade,
  updateTradesBatch,
} from "../../persistence/firestore-persistence";
import { addAlerts } from "../../persistence/firestore-persistence";
import type {
  Alert,
  OpenPosition,
  PersistedState,
  TradeRecord,
} from "../../types";

type TradePatchEntry = { id: string; patch: Partial<TradeRecord> };

export class CyclePersistence {
  private tradeInserts: TradeRecord[] = [];
  private tradePatchById = new Map<string, Partial<TradeRecord>>();
  private positionUpserts = new Map<string, OpenPosition>();
  private positionDeletes = new Set<string>();
  private pendingAlerts: Alert[] = [];
  private stateDirty = false;

  /**
   * Mark the cycle's mutable `state` as needing a `saveState(state)` flush.
   * Mutation of state itself is expected to happen before this is called.
   */
  markStateDirty(): void {
    this.stateDirty = true;
  }

  /**
   * Queue a brand-new trade row (e.g. from the executor on a fresh entry).
   * Trade inserts are flushed before patches so the patch path remains
   * idempotent for top-up cycles within the same flush.
   */
  queueTradeInsert(trade: TradeRecord): void {
    this.tradeInserts.push(trade);
  }

  /**
   * Queue a partial update for an existing trade. Subsequent calls for the
   * same id merge into one patch — last-write-wins per field.
   */
  queueTradePatch(id: string, patch: Partial<TradeRecord>): void {
    const existing = this.tradePatchById.get(id);
    if (existing) {
      this.tradePatchById.set(id, { ...existing, ...patch });
    } else {
      this.tradePatchById.set(id, { ...patch });
    }
  }

  /** Upsert a position; later calls for the same ticker win. */
  queuePositionUpsert(pos: OpenPosition): void {
    this.positionDeletes.delete(pos.ticker);
    this.positionUpserts.set(pos.ticker, pos);
  }

  /** Schedule a position deletion; cancels any pending upsert for the ticker. */
  queuePositionDelete(ticker: string): void {
    this.positionUpserts.delete(ticker);
    this.positionDeletes.add(ticker);
  }

  /** Buffer alerts so they go out in a single `addAlerts` write. */
  queueAlerts(alerts: Alert[]): void {
    if (alerts.length === 0) return;
    this.pendingAlerts.push(...alerts);
  }

  /** Snapshot of queued trade patches — handy for tests / debug logging. */
  pendingTradePatches(): TradePatchEntry[] {
    return Array.from(this.tradePatchById.entries()).map(([id, patch]) => ({
      id,
      patch,
    }));
  }

  hasPendingWork(): boolean {
    return (
      this.stateDirty ||
      this.tradeInserts.length > 0 ||
      this.tradePatchById.size > 0 ||
      this.positionUpserts.size > 0 ||
      this.positionDeletes.size > 0 ||
      this.pendingAlerts.length > 0
    );
  }

  async flush(state: PersistedState): Promise<void> {
    const pendingInserts = this.tradeInserts.splice(0);
    const pendingPatches: TradePatchEntry[] = Array.from(
      this.tradePatchById.entries(),
    ).map(([id, patch]) => ({ id, patch }));
    this.tradePatchById.clear();
    const pendingUpserts = Array.from(this.positionUpserts.values());
    this.positionUpserts.clear();
    const pendingDeletes = Array.from(this.positionDeletes);
    this.positionDeletes.clear();
    const pendingAlerts = this.pendingAlerts.splice(0);
    const stateDirty = this.stateDirty;
    this.stateDirty = false;

    const work: Array<Promise<unknown>> = [];

    if (stateDirty) work.push(saveState(state));
    for (const trade of pendingInserts) work.push(saveTrade(trade));
    if (pendingPatches.length > 0)
      work.push(updateTradesBatch(pendingPatches));
    for (const pos of pendingUpserts) work.push(savePosition(pos));
    for (const ticker of pendingDeletes) work.push(deletePosition(ticker));
    if (pendingAlerts.length > 0) work.push(addAlerts(pendingAlerts));

    if (work.length === 0) return;
    await Promise.all(work);
  }
}

export function createCyclePersistence(): CyclePersistence {
  return new CyclePersistence();
}

import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  CyclePersistence,
  createCyclePersistence,
} from "../bot/cycle/persistence";
import type { OpenPosition, PersistedState, TradeRecord } from "../types";
import { etDayPrefix } from "../utils/pnl";

const saveState = vi.fn().mockResolvedValue(undefined);
const updateTradesBatch = vi.fn().mockResolvedValue(undefined);
const savePosition = vi.fn().mockResolvedValue(undefined);
const deletePosition = vi.fn().mockResolvedValue(undefined);
const saveTrade = vi.fn().mockResolvedValue(undefined);
const addAlerts = vi.fn().mockResolvedValue(undefined);

vi.mock("../persistence/firestore-persistence", () => ({
  saveState: (...args: unknown[]) => saveState(...args),
  updateTradesBatch: (...args: unknown[]) => updateTradesBatch(...args),
  savePosition: (...args: unknown[]) => savePosition(...args),
  deletePosition: (...args: unknown[]) => deletePosition(...args),
  saveTrade: (...args: unknown[]) => saveTrade(...args),
  addAlerts: (...args: unknown[]) => addAlerts(...args),
}));

function baseState(): PersistedState {
  return {
    paused: false,
    dailyNetRealizedPnl: 0,
    lastResetDate: etDayPrefix(),
    paperBalance: 10_000,
    scanCount: 0,
    lastScanAt: null,
    startedAt: new Date().toISOString(),
  };
}

function baseTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: "t1",
    ticker: "KX-TEST",
    title: "",
    yesOrderId: "",
    noOrderId: "",
    yesPrice: 0.5,
    noPrice: 0,
    yesContracts: 10,
    noContracts: 0,
    totalCost: 5,
    totalFees: 0.1,
    edgePct: 0,
    status: "open",
    pnl: null,
    settledAt: null,
    marketCloseAt: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function basePosition(overrides: Partial<OpenPosition> = {}): OpenPosition {
  return {
    ticker: "KX-TEST",
    title: "",
    yesOrderId: "",
    noOrderId: "",
    yesClientOrderId: "",
    noClientOrderId: "",
    yesPrice: 0.5,
    noPrice: 0,
    yesContracts: 10,
    noContracts: 0,
    totalCost: 5,
    openedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("CyclePersistence", () => {
  beforeEach(() => {
    saveState.mockClear();
    updateTradesBatch.mockClear();
    savePosition.mockClear();
    deletePosition.mockClear();
    saveTrade.mockClear();
    addAlerts.mockClear();
  });

  it("does no Firestore work when nothing is queued", async () => {
    const uow = createCyclePersistence();
    await uow.flush(baseState());
    expect(saveState).not.toHaveBeenCalled();
    expect(updateTradesBatch).not.toHaveBeenCalled();
    expect(savePosition).not.toHaveBeenCalled();
    expect(deletePosition).not.toHaveBeenCalled();
  });

  it("flushes ≤ 1 updateTradesBatch and ≤ 1 saveState per cycle", async () => {
    const uow = new CyclePersistence();
    uow.queueTradePatch("a", { pnl: 1 });
    uow.queueTradePatch("b", { pnl: 2 });
    uow.queueTradePatch("c", { pnl: 3 });
    uow.markStateDirty();

    await uow.flush(baseState());

    expect(updateTradesBatch).toHaveBeenCalledTimes(1);
    const batch = updateTradesBatch.mock.calls[0]![0] as Array<{ id: string }>;
    expect(batch.map((b) => b.id).sort()).toEqual(["a", "b", "c"]);
    expect(saveState).toHaveBeenCalledTimes(1);
  });

  it("merges repeated patches for the same trade id", async () => {
    const uow = new CyclePersistence();
    uow.queueTradePatch("a", { pnl: 1 });
    uow.queueTradePatch("a", { status: "settled", pnl: 2 });

    await uow.flush(baseState());

    expect(updateTradesBatch).toHaveBeenCalledTimes(1);
    const batch = updateTradesBatch.mock.calls[0]![0] as Array<{
      id: string;
      patch: Partial<TradeRecord>;
    }>;
    expect(batch).toHaveLength(1);
    expect(batch[0]!.id).toBe("a");
    expect(batch[0]!.patch).toMatchObject({ status: "settled", pnl: 2 });
  });

  it("position upsert + later delete on the same ticker resolves to one delete", async () => {
    const uow = new CyclePersistence();
    uow.queuePositionUpsert(basePosition());
    uow.queuePositionDelete("KX-TEST");
    await uow.flush(baseState());
    expect(savePosition).not.toHaveBeenCalled();
    expect(deletePosition).toHaveBeenCalledWith("KX-TEST");
  });

  it("delete then upsert on the same ticker resolves to one upsert", async () => {
    const uow = new CyclePersistence();
    uow.queuePositionDelete("KX-TEST");
    uow.queuePositionUpsert(basePosition());
    await uow.flush(baseState());
    expect(deletePosition).not.toHaveBeenCalled();
    expect(savePosition).toHaveBeenCalledTimes(1);
  });

  it("trade inserts go through saveTrade (one call per insert)", async () => {
    const uow = new CyclePersistence();
    uow.queueTradeInsert(baseTrade({ id: "new1" }));
    uow.queueTradeInsert(baseTrade({ id: "new2" }));
    await uow.flush(baseState());
    expect(saveTrade).toHaveBeenCalledTimes(2);
  });

  it("clears queued work after flush so subsequent flushes are no-ops", async () => {
    const uow = new CyclePersistence();
    uow.queueTradePatch("a", { pnl: 1 });
    uow.markStateDirty();
    await uow.flush(baseState());
    saveState.mockClear();
    updateTradesBatch.mockClear();

    await uow.flush(baseState());
    expect(updateTradesBatch).not.toHaveBeenCalled();
    expect(saveState).not.toHaveBeenCalled();
  });
});

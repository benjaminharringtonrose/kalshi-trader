/**
 * Pure mode selection for the trading cycle. No I/O, no side effects — just
 * looks at the current `PersistedState` + `RiskManager` snapshot + the wall
 * clock and decides which handler to run.
 *
 * Mode semantics:
 *  - `manual-pause`   — bot is paused by the operator (not by entry-hours).
 *                       Minimal touch: backfill placeholder titles + sync
 *                       daily P&L + writeStatusDocs. No exits / settlements.
 *  - `idle-minimal`   — restricted entry hour, but the heavy idle pass has
 *                       already run this ET hour. Backfill titles, settle
 *                       anything outstanding, write dashboard.
 *  - `idle-heavy`     — restricted entry hour, first time through this hour.
 *                       Exits + settlements + dashboard scan, but no broad
 *                       market scan / entries.
 *  - `full`           — normal cycle: scan → entries → exits → settlements.
 *
 * Dry-run intentionally bypasses `manual-pause` so a paused bot can still be
 * dry-run end-to-end for diagnostics.
 */
import type { PersistedState } from "../../types";
import type { RiskManager } from "../policy/risk";
import { isEntryHourBlockedNow } from "../policy/entry-hours";

export type CycleMode = "manual-pause" | "idle-minimal" | "idle-heavy" | "full";

export type CycleModeSelection = {
  mode: CycleMode;
  /** Populated for idle modes so the engine can stamp `entryHoursHeavyIdleLastEtHour`. */
  hourEt: number | null;
};

export function selectCycleMode(args: {
  state: PersistedState;
  riskManager: RiskManager;
  dryRun: boolean;
  nowMs: number;
}): CycleModeSelection {
  if (
    args.riskManager.isPaused() &&
    !args.state.pausedByEntryHours &&
    !args.dryRun
  ) {
    return { mode: "manual-pause", hourEt: null };
  }

  const block = isEntryHourBlockedNow(args.nowMs);
  if (block.blocked && block.hourEt !== null) {
    const alreadyRan =
      args.state.entryHoursHeavyIdleLastEtHour === block.hourEt;
    return {
      mode: alreadyRan ? "idle-minimal" : "idle-heavy",
      hourEt: block.hourEt,
    };
  }

  return { mode: "full", hourEt: null };
}

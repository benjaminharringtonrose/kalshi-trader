import { promises as fs } from "fs";
import * as path from "path";
import type { TradeRecord } from "../types";
import { loadTrades } from "../persistence/firestore-persistence";
import { createLogger } from "../utils/logger";

const log = createLogger("training-data");

/** When `AI_TRAINING_SYNTHETIC_JSONL` is unset, training loads this file if it exists (`functions/` cwd). */
export const DEFAULT_SYNTHETIC_SETTLED_JSONL = "ml-datasets/synthetic-settled.jsonl";

function syntheticJsonlExplicitlyDisabled(raw: string): boolean {
  return /^(none|off|0)$/i.test(raw.trim());
}

/**
 * Resolve path to synthetic JSONL: explicit env path, or default file if present, or no synthetic.
 * Set `AI_TRAINING_SYNTHETIC_JSONL=none` (or `off` / `0`) to skip even when the default file exists.
 */
async function resolveSyntheticJsonlPathForTraining(): Promise<string | undefined> {
  const raw = process.env.AI_TRAINING_SYNTHETIC_JSONL?.trim() ?? "";
  if (syntheticJsonlExplicitlyDisabled(raw)) {
    return undefined;
  }
  if (raw.length > 0) {
    return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
  }
  const defaultAbs = path.resolve(process.cwd(), DEFAULT_SYNTHETIC_SETTLED_JSONL);
  try {
    await fs.stat(defaultAbs);
    log.info("Using default synthetic JSONL for training", { path: defaultAbs });
    return defaultAbs;
  } catch {
    log.info("Default synthetic JSONL not found; training without synthetic rows", {
      path: defaultAbs,
    });
    return undefined;
  }
}

function optionalPositiveInt(key: string): number | undefined {
  const raw = process.env[key]?.trim();
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n;
}

/**
 * Load synthetic `TradeRecord` JSONL written by `build-synthetic-settled-dataset`.
 * One JSON object per line; lines starting with `#` are ignored.
 */
export async function loadSyntheticTradeRecordsFromJsonl(
  filePath: string,
): Promise<TradeRecord[]> {
  const abs = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(process.cwd(), filePath);
  const raw = await fs.readFile(abs, "utf8");
  const out: TradeRecord[] = [];
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    try {
      const row = JSON.parse(t) as TradeRecord;
      if (row && typeof row.id === "string" && row.synthetic === true) {
        out.push(row);
      }
    } catch {
      log.warn("Skipping bad JSONL line in synthetic file", {
        preview: t.slice(0, 80),
      });
    }
  }
  return out;
}

export interface LstmTrainingDataLoadResult {
  trades: TradeRecord[];
  realSettledCount: number;
  syntheticCount: number;
  syntheticPath: string | null;
  syntheticCapped: boolean;
}

/**
 * Firestore settled trades + optional synthetic JSONL.
 * By default, merges `ml-datasets/synthetic-settled.jsonl` when that file exists (from `functions/` cwd).
 * Override path with `AI_TRAINING_SYNTHETIC_JSONL`, or set it to `none` / `off` / `0` to skip synthetic rows.
 * Synthetic rows are **training only** — not used by live executor or default backtest.
 */
export async function loadSettledTradesForLstmTraining(): Promise<LstmTrainingDataLoadResult> {
  const all = await loadTrades();
  const realSettled = all.filter(
    (t) => t.status === "settled" && t.pnl !== null && t.synthetic !== true,
  );

  const synPath = await resolveSyntheticJsonlPathForTraining();
  let synthetic: TradeRecord[] = [];
  let syntheticCapped = false;

  if (synPath) {
    try {
      synthetic = await loadSyntheticTradeRecordsFromJsonl(synPath);
    } catch (err) {
      log.error("Failed to read synthetic training JSONL", {
        synPath,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
    const cap = optionalPositiveInt("AI_TRAINING_SYNTHETIC_MAX_ROWS");
    if (cap !== undefined && synthetic.length > cap) {
      synthetic = synthetic.slice(0, cap);
      syntheticCapped = true;
    }
    log.info("Loaded synthetic training rows from JSONL", {
      path: synPath,
      count: synthetic.length,
      capped: syntheticCapped,
    });
  }

  const merged = [...realSettled, ...synthetic].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );

  const wins = merged.filter((t) => (t.pnl ?? 0) > 0).length;
  log.info("LSTM training data merge", {
    realSettled: realSettled.length,
    synthetic: synthetic.length,
    merged: merged.length,
    winRate: merged.length > 0 ? wins / merged.length : 0,
    syntheticPath: synPath ?? null,
  });

  return {
    trades: merged,
    realSettledCount: realSettled.length,
    syntheticCount: synthetic.length,
    syntheticPath: synPath ?? null,
    syntheticCapped,
  };
}

import { promises as fs } from "fs";
import * as path from "path";
import type { TradeRecord } from "../types";
import { loadTrades } from "../persistence/firestore-persistence";
import { createLogger } from "../utils/logger";

const log = createLogger("training-data");

function optionalEnvPath(key: string): string | undefined {
  const raw = process.env[key]?.trim();
  if (!raw) return undefined;
  return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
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
 * Firestore settled trades + optional synthetic JSONL (`AI_TRAINING_SYNTHETIC_JSONL`).
 * Synthetic rows are **training only** — not used by live executor or default backtest.
 */
export async function loadSettledTradesForLstmTraining(): Promise<LstmTrainingDataLoadResult> {
  const all = await loadTrades();
  const realSettled = all.filter(
    (t) => t.status === "settled" && t.pnl !== null && t.synthetic !== true,
  );

  const synPath = optionalEnvPath("AI_TRAINING_SYNTHETIC_JSONL");
  let synthetic: TradeRecord[] = [];
  let syntheticCapped = false;

  if (synPath) {
    try {
      synthetic = await loadSyntheticTradeRecordsFromJsonl(synPath);
    } catch (err) {
      log.error("Failed to read AI_TRAINING_SYNTHETIC_JSONL", {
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

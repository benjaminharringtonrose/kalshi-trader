import { promises as fs } from "fs";
import * as path from "path";
import type { TradeRecord } from "../../types";
import { buildAiModelConfigFromEnv } from "../../config";
import { loadTrades } from "../../services/firestore-service";
import { createLogger } from "../../utils/logger";
import { isExternalTrade } from "../../utils/trade-filters";

const log = createLogger("training-data");

/** Default synthetic JSONL path (relative to `functions/` cwd). */
export const DEFAULT_SYNTHETIC_SETTLED_JSONL =
  "src/gru/datasets/synthetic-settled.jsonl";

export function isTrainingSyntheticJsonlDisabled(raw: string): boolean {
  return /^(none|off|0)$/i.test(raw.trim());
}

/**
 * Resolve synthetic JSONL path from `AiModelConfig.trainingSyntheticJsonl`.
 * Disabled when `none` / `off` / `0`; otherwise treats the value as a filesystem path.
 */
export function resolveSyntheticJsonlPath(
  trainingSyntheticJsonl: string,
): string | undefined {
  const raw = trainingSyntheticJsonl.trim();
  if (isTrainingSyntheticJsonlDisabled(raw) || raw.length === 0) {
    return undefined;
  }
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

export interface GruTrainingDataLoadResult {
  trades: TradeRecord[];
  realSettledCount: number;
  syntheticCount: number;
  syntheticPath: string | null;
  syntheticCapped: boolean;
  /** Kalshi import rows excluded from training merge. */
  externalTradesExcluded: number;
}

export interface LoadSettledTradesForGruTrainingOptions {
  /** From `buildAiModelConfigFromEnv().trainingSyntheticJsonl` when omitted. */
  trainingSyntheticJsonl?: string;
}

/**
 * Firestore settled trades + optional synthetic JSONL.
 * Merges `src/gru/datasets/synthetic-settled.jsonl` when `AI_TRAINING_SYNTHETIC_JSONL`
 * points at it (or another path). Set `trainingSyntheticJsonl` to `none` / `off` / `0`
 * to skip synthetic rows.
 * Synthetic rows are **training only** — not used by live executor or default backtest.
 */
export async function loadSettledTradesForGruTraining(
  options: LoadSettledTradesForGruTrainingOptions = {},
): Promise<GruTrainingDataLoadResult> {
  const trainingSyntheticJsonl =
    options.trainingSyntheticJsonl ??
    buildAiModelConfigFromEnv().trainingSyntheticJsonl;

  const all = await loadTrades();
  const realSettled = all.filter(
    (t) =>
      t.status === "settled" &&
      t.pnl !== null &&
      t.synthetic !== true &&
      !isExternalTrade(t),
  );
  const externalExcluded = all.filter(
    (t) =>
      t.status === "settled" &&
      t.pnl !== null &&
      t.synthetic !== true &&
      isExternalTrade(t),
  ).length;

  let synPath = resolveSyntheticJsonlPath(trainingSyntheticJsonl);
  let synthetic: TradeRecord[] = [];
  let syntheticCapped = false;

  if (synPath) {
    try {
      await fs.access(synPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        log.info(
          "Synthetic training JSONL not found; training without synthetic rows",
          {
            path: synPath,
            trainingSyntheticJsonl,
          },
        );
        synPath = undefined;
      } else {
        throw err;
      }
    }
  }

  if (synPath) {
    try {
      synthetic = await loadSyntheticTradeRecordsFromJsonl(synPath);
    } catch (err) {
      log.error("Failed to read synthetic training JSONL", {
        synPath,
        trainingSyntheticJsonl,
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
  log.info("GRU training data merge", {
    realSettled: realSettled.length,
    externalExcluded,
    synthetic: synthetic.length,
    merged: merged.length,
    winRate: merged.length > 0 ? wins / merged.length : 0,
    syntheticPath: synPath ?? null,
    trainingSyntheticJsonl,
  });

  return {
    trades: merged,
    realSettledCount: realSettled.length,
    syntheticCount: synthetic.length,
    syntheticPath: synPath ?? null,
    syntheticCapped,
    externalTradesExcluded: externalExcluded,
  };
}

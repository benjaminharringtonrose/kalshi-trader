import type { TradeRecord } from "../../types";
import { buildTradeFeatureVector, normalizeFeatureVector } from "../training/features";
import { loadLatestGruInferenceModel } from "../models/inference";
import { applyTemperatureToProb } from "./loss-metrics";
import { createLogger } from "../../utils/logger";

const log = createLogger("gru-entry-prob-replay");

function alignFeatureRow(row: number[], featureCount: number): number[] {
  if (row.length === featureCount) return row;
  if (row.length > featureCount) return row.slice(0, featureCount);
  return [...row, ...new Array(featureCount - row.length).fill(0)];
}

/**
 * Replays win probability at each trade's entry using training-parity sequences
 * (all timesteps from `buildTradeFeatureVector`) and the latest persisted GRU.
 */
export async function replayEntryWinProbsForTrades(args: {
  settledTrades: TradeRecord[];
  sequenceLength: number;
  labelDeadzonePnl?: number;
}): Promise<Map<string, number> | null> {
  const loaded = await loadLatestGruInferenceModel();
  if (!loaded) {
    log.warn("Cannot replay entry probabilities: no loadable latest model");
    return null;
  }

  const deadzone = Math.max(0, args.labelDeadzonePnl ?? 0);
  const sorted = args.settledTrades
    .filter((t) => t.status === "settled" && t.pnl !== null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const rows = sorted.filter((t) => Math.abs(t.pnl ?? 0) >= deadzone);
  const { sequenceLength } = args;
  const { normalization, featureCount, calibrationTemperature } = loaded;
  const out = new Map<string, number>();

  for (let i = sequenceLength - 1; i < rows.length; i++) {
    const seq: number[][] = [];
    for (let j = i - sequenceLength + 1; j <= i; j++) {
      const raw = buildTradeFeatureVector(rows[j]!);
      seq.push(
        normalizeFeatureVector(
          alignFeatureRow(raw, featureCount),
          normalization,
        ),
      );
    }
    const xs = loaded.tf.tensor3d([seq], [1, sequenceLength, seq[0]!.length]);
    try {
      const predRaw = loaded.model.predict(xs);
      const pred = Array.isArray(predRaw)
        ? (predRaw[0] as import("@tensorflow/tfjs").Tensor)
        : (predRaw as import("@tensorflow/tfjs").Tensor);
      const predArray = await pred.data();
      const pRaw = Math.max(0, Math.min(1, predArray[0] ?? 0.5));
      const p = applyTemperatureToProb(pRaw, calibrationTemperature);
      out.set(rows[i]!.id, p);
      if (Array.isArray(predRaw)) {
        loaded.tf.dispose([xs, ...predRaw]);
      } else {
        loaded.tf.dispose([xs, pred]);
      }
    } catch (error) {
      loaded.tf.dispose(xs);
      log.warn("Replay predict failed for trade", {
        tradeId: rows[i]!.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  log.info("Replayed entry win probabilities for pred-win training filter", {
    modelVersion: loaded.modelVersion,
    tradesReplayed: out.size,
    sequenceLength,
  });
  return out;
}

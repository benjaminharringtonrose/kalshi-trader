/**
 * Backtest the last-step tabular MLP on the same training-parity sequence rows as GRU.
 *
 * Run: cd functions && npm run backtest:tabular [-- --threshold=0.68] [-- --oos]
 */
import * as dotenv from "dotenv";
import * as path from "path";
import { buildAiModelConfigFromEnv } from "../config";
import { loadTrades } from "../persistence/firestore-persistence";
import {
  buildTrainingParityBacktestRows,
  countRowsAfterDeadzone,
  validationSplitMinSequenceIndex,
} from "../gru/evaluation/backtest";
import {
  loadTabularBaseline,
  predictTabularBatch,
} from "../gru/evaluation/tabular-baseline";
import { evaluateBinaryMetrics } from "../gru/training/features";
import { ensureAdminApp } from "../utils/firebase-admin-init";

const FUNCTIONS_ROOT = path.resolve(__dirname, "..", "..");
dotenv.config({ path: path.join(FUNCTIONS_ROOT, ".env") });

function parseArgs(argv: string[]): {
  oos: boolean;
  threshold: number | null;
} {
  let oos = false;
  let threshold: number | null = null;
  for (const a of argv) {
    if (a === "--oos") oos = true;
    else if (a.startsWith("--threshold=")) {
      const n = Number(a.slice("--threshold=".length));
      if (Number.isFinite(n)) threshold = n;
    }
  }
  return { oos, threshold };
}

async function main(): Promise<void> {
  ensureAdminApp();
  const { oos, threshold: thresholdArg } = parseArgs(process.argv.slice(2));
  const aiCfg = buildAiModelConfigFromEnv();
  const confidenceThreshold = thresholdArg ?? aiCfg.confidenceThreshold;

  const loaded = await loadTabularBaseline();
  if (!loaded) {
    console.error("No tabular baseline found. Run: npm run train:tabular");
    process.exit(1);
  }
  const { artifact, model } = loaded;

  const trades = await loadTrades();
  const rowCount = countRowsAfterDeadzone(trades, aiCfg.labelDeadzonePnl);
  const sequenceLength = aiCfg.sequenceLength;
  if (rowCount < sequenceLength) {
    console.error(`Not enough settled trades (${rowCount}).`);
    process.exit(1);
  }

  let minSequenceIndex = 0;
  if (oos) {
    minSequenceIndex = validationSplitMinSequenceIndex({
      settledAfterDeadzoneCount: rowCount,
      sequenceLength,
      validationSplit: aiCfg.validationSplit,
    });
  }

  const rows = buildTrainingParityBacktestRows({
    trades,
    sequenceLength,
    labelDeadzonePnl: aiCfg.labelDeadzonePnl,
    normalization: artifact.normalization,
    featureCount: artifact.featureNames.length,
    minSequenceIndex,
  });

  const lastStepRows = rows.map(
    (r) => r.seqNormalized[r.seqNormalized.length - 1]!,
  );
  const probs = await predictTabularBatch({
    model,
    rows: lastStepRows,
    calibrationTemperature: artifact.calibrationTemperature,
  });

  const labels = rows.map((r) => (r.pnl > 0 ? 1 : 0));
  const metrics = evaluateBinaryMetrics(probs, labels, confidenceThreshold);
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < probs.length; i++) {
    const pred = probs[i]! >= confidenceThreshold ? 1 : 0;
    const label = labels[i]!;
    if (pred === 1 && label === 1) tp++;
    else if (pred === 1 && label === 0) fp++;
    else if (pred === 0 && label === 0) tn++;
    else fn++;
  }

  console.log("Tabular baseline backtest (last-step MLP)");
  console.log(`  modelVersion:          ${artifact.modelVersion}`);
  console.log(
    `  sequences evaluated:   ${rows.length}${oos ? " (OOS tail)" : ""}`,
  );
  console.log(`  confidenceThreshold:   ${confidenceThreshold}`);
  console.log("");
  console.log(`  TP  FP  (pred win / actual win | pred win / actual loss)`);
  console.log(`  ${String(tp).padStart(3)}  ${String(fp).padStart(3)}`);
  console.log(`  FN  TN`);
  console.log(`  ${String(fn).padStart(3)}  ${String(tn).padStart(3)}`);
  console.log(`  precision (win):    ${metrics.precision.toFixed(4)}`);
  console.log(`  recall (win):       ${metrics.recall.toFixed(4)}`);
  console.log(`  auc:                ${metrics.auc.toFixed(4)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

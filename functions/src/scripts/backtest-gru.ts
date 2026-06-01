/**
 * Backtest the persisted GRU against settled trades (known P&L / win–loss).
 *
 * Uses **training-parity** sequences: every timestep is `buildTradeFeatureVector(trade)`
 * with the **saved** normalization from the model artifact (same scaling as training/inference).
 * Live inference uses `buildSignalFeatureVector` on the final step only; numbers may differ slightly.
 *
 * Auth: same as other scripts (GOOGLE_APPLICATION_CREDENTIALS or functions/service-account.json).
 *
 * Run: cd functions && npm run backtest
 *
 * Flags:
 *   --oos          Only sequences in the validation tail (same time split fraction as training).
 *   --threshold=N  Override win/loss threshold (default: config / env).
 *   --limit=N      Evaluate at most the last N sequences (after filters), for quick runs.
 *   --json-out=PATH  Write full result JSON.
 */

import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";
import { ensureAdminApp } from "../utils/firebase-admin-init";
import { loadTrades, loadAiModelStatus } from "../persistence/firestore-persistence";
import { buildAiModelConfigFromEnv } from "../config";
import { buildGruBacktestArchivePayload } from "../ml/gru-backtest-config-snapshot";
import { loadLatestGruInferenceModel } from "../ml/gru-inference";
import {
  backtestSliceKeyFromCli,
  writeBacktestingResultsForModel,
} from "./backtest-gru-results";
import {
  buildTrainingParityBacktestRows,
  backtestThresholdSweepGrid,
  collectGruBacktestCalibratedProbs,
  countRowsAfterDeadzone,
  ensureBacktestFeatureEnv,
  runGruBacktestOnSequences,
  validationSplitMinSequenceIndex,
  type GruProbDiagnostics,
  type ProbDistributionSummary,
} from "../ml/gru-backtest";
import {
  bestThresholdByTrustPnl,
  confusionAtThreshold,
  thresholdSweepFromArrays,
} from "../ml/loss-metrics";
import { evaluateBinaryMetrics } from "../ml/gru-features";

dotenv.config();

const OOS_FLAG = "--oos";
const SWEEP_FLAG = "--sweep";
const THRESHOLD_PREFIX = "--threshold=";
const LIMIT_PREFIX = "--limit=";
const JSON_OUT_PREFIX = "--json-out=";
const SWEEP_MIN_PREFIX = "--sweep-min=";
const SWEEP_MAX_PREFIX = "--sweep-max=";
const SWEEP_STEP_PREFIX = "--sweep-step=";

function parseArgs(argv: string[]): {
  oos: boolean;
  sweep: boolean;
  threshold: number | null;
  limit: number | null;
  jsonOut: string | null;
  sweepMin: number;
  sweepMax: number;
  sweepStep: number;
} {
  let oos = false;
  let sweep = false;
  let threshold: number | null = null;
  let limit: number | null = null;
  let jsonOut: string | null = null;
  let sweepMin = 0.5;
  let sweepMax = 0.9;
  let sweepStep = 0.05;
  for (const a of argv) {
    if (a === OOS_FLAG) oos = true;
    else if (a === SWEEP_FLAG) sweep = true;
    else if (a.startsWith(SWEEP_MIN_PREFIX)) {
      const n = Number.parseFloat(a.slice(SWEEP_MIN_PREFIX.length));
      if (Number.isFinite(n)) sweepMin = n;
    } else if (a.startsWith(SWEEP_MAX_PREFIX)) {
      const n = Number.parseFloat(a.slice(SWEEP_MAX_PREFIX.length));
      if (Number.isFinite(n)) sweepMax = n;
    } else if (a.startsWith(SWEEP_STEP_PREFIX)) {
      const n = Number.parseFloat(a.slice(SWEEP_STEP_PREFIX.length));
      if (Number.isFinite(n) && n > 0) sweepStep = n;
    } else if (a.startsWith(THRESHOLD_PREFIX)) {
      const n = Number.parseFloat(a.slice(THRESHOLD_PREFIX.length));
      if (Number.isFinite(n)) threshold = n;
    } else if (a.startsWith(LIMIT_PREFIX)) {
      const n = Number.parseInt(a.slice(LIMIT_PREFIX.length), 10);
      if (Number.isFinite(n) && n > 0) limit = n;
    } else if (a.startsWith(JSON_OUT_PREFIX)) {
      const p = a.slice(JSON_OUT_PREFIX.length).trim();
      if (p.length > 0) jsonOut = p;
    }
  }
  return { oos, sweep, threshold, limit, jsonOut, sweepMin, sweepMax, sweepStep };
}

async function runThresholdSweep(args: {
  loaded: Awaited<ReturnType<typeof loadLatestGruInferenceModel>>;
  rows: ReturnType<typeof buildTrainingParityBacktestRows>;
  aiCfg: ReturnType<typeof buildAiModelConfigFromEnv>;
  sweepMin: number;
  sweepMax: number;
  sweepStep: number;
  jsonOut: string | null;
}): Promise<void> {
  const { loaded, rows, aiCfg, sweepMin, sweepMax, sweepStep, jsonOut } = args;
  if (!loaded) return;

  const { probs, labels, pnls } = await collectGruBacktestCalibratedProbs({
    loaded,
    rows,
  });

  const inBoundsIdx: number[] = [];
  for (let i = 0; i < probs.length; i++) {
    const p = probs[i]!;
    if (
      p >= aiCfg.confidenceLowerBound &&
      p <= aiCfg.confidenceUpperBound
    ) {
      inBoundsIdx.push(i);
    }
  }
  const probsIn = inBoundsIdx.map((i) => probs[i]!);
  const labelsIn = inBoundsIdx.map((i) => labels[i]!);
  const pnlsIn = inBoundsIdx.map((i) => pnls[i]!);

  const thresholds = backtestThresholdSweepGrid(sweepMin, sweepMax, sweepStep);
  const baseRows = thresholdSweepFromArrays(
    probsIn,
    labelsIn,
    pnlsIn,
    thresholds,
  );

  const sweepRows = baseRows.map((row) => {
    const m = evaluateBinaryMetrics(probsIn, labelsIn, row.threshold);
    const c = confusionAtThreshold(probsIn, labelsIn, row.threshold);
    return {
      ...row,
      precision: m.precision,
      recall: m.recall,
      fp: c.fp,
      fn: c.fn,
    };
  });

  const best = bestThresholdByTrustPnl(baseRows);
  const liveRow = sweepRows.find(
    (r) => Math.abs(r.threshold - aiCfg.confidenceThreshold) < 1e-6,
  );

  console.log("Threshold sweep (in-bounds rows, calibrated p)");
  console.log(
    `  band: [${aiCfg.confidenceLowerBound}, ${aiCfg.confidenceUpperBound}]  sequences: ${rows.length}  in-bounds: ${probsIn.length}`,
  );
  console.log(
    `  grid: ${thresholds[0]?.toFixed(2)} … ${thresholds[thresholds.length - 1]?.toFixed(2)} step ${sweepStep}`,
  );
  console.log("");
  console.log(
    "  thresh  accept   prec%  recall%    FP    FN  trustPnl",
  );
  for (const r of sweepRows) {
    const mark =
      Math.abs(r.threshold - aiCfg.confidenceThreshold) < 1e-6 ? " *" : "";
    console.log(
      `  ${r.threshold.toFixed(2)}  ${String(r.accepted).padStart(6)}  ${(100 * r.precision).toFixed(1).padStart(6)}  ${(100 * r.recall).toFixed(1).padStart(6)}  ${String(r.fp).padStart(4)}  ${String(r.fn).padStart(4)}  ${r.trustPnl >= 0 ? "+" : ""}$${r.trustPnl.toFixed(2)}${mark}`,
    );
  }
  console.log("");
  console.log("  * = live confidenceThreshold");
  if (best) {
    console.log(
      `  Best Trust P&L: threshold ${best.threshold.toFixed(2)} → $${best.trustPnl.toFixed(2)}`,
    );
  }
  if (liveRow) {
    console.log(
      `  Live @ ${aiCfg.confidenceThreshold}: Trust P&L $${liveRow.trustPnl.toFixed(2)}, precision ${(100 * liveRow.precision).toFixed(1)}%, FP ${liveRow.fp}`,
    );
  }
  console.log("");

  if (jsonOut) {
    const abs = path.isAbsolute(jsonOut)
      ? jsonOut
      : path.resolve(process.cwd(), jsonOut);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(
      abs,
      JSON.stringify(
        {
          modelVersion: loaded.modelVersion,
          sequencesEvaluated: rows.length,
          inBoundsSamples: probsIn.length,
          confidenceLowerBound: aiCfg.confidenceLowerBound,
          confidenceUpperBound: aiCfg.confidenceUpperBound,
          sweepRows,
          bestByTrustPnl: best,
        },
        null,
        2,
      ),
      "utf8",
    );
    console.log(`Wrote sweep JSON to ${abs}`);
  }
}

function printDistributionSummary(
  label: string,
  s: ProbDistributionSummary,
): void {
  if (s.count === 0) return;
  console.log(`  ${label}`);
  console.log(
    `    n=${s.count}  min=${s.min.toFixed(4)}  max=${s.max.toFixed(4)}  mean=${s.mean.toFixed(4)}  std=${s.std.toFixed(4)}`,
  );
  if (s.deciles.length > 0) {
    console.log(
      `    deciles p0..p100: ${s.deciles.map((x) => x.toFixed(3)).join(" ")}`,
    );
  }
  const counts = s.histogram10.map((b) => b.count).join(" ");
  console.log(`    hist [0,1) 10 bins (counts): ${counts}`);
}

function printCalibrationDiagnostics(
  d: GruProbDiagnostics,
  threshold: number,
  temperature: number,
): void {
  console.log("Probability diagnostics (same backtest slice)");
  console.log(`  decision threshold:     ${threshold}`);
  console.log(`  calibration T:          ${temperature.toFixed(4)}`);
  console.log(
    `  raw logit: mean=${d.rawLogit.mean.toFixed(4)} std=${d.rawLogit.std.toFixed(4)} min=${d.rawLogit.min.toFixed(4)} max=${d.rawLogit.max.toFixed(4)}`,
  );
  console.log(
    `  mean(cal) - mean(raw):  ${d.meanShiftCalibration >= 0 ? "+" : ""}${d.meanShiftCalibration.toFixed(4)}`,
  );
  console.log(
    `  frac p_raw >= threshold: ${(100 * d.fractionRawGteThreshold).toFixed(2)}%`,
  );
  console.log(
    `  frac p_cal >= threshold: ${(100 * d.fractionCalibratedGteThreshold).toFixed(2)}%`,
  );
  console.log(
    `  pred agree (raw vs cal): ${(100 * d.fractionPredAgreementRawVsCalibrated).toFixed(2)}%`,
  );
  console.log("");
  printDistributionSummary("raw sigmoid (pre-temperature)", d.rawSigmoid);
  console.log("");
  printDistributionSummary("calibrated p (post-temperature)", d.calibrated);
  console.log("");
}

function interpretDiagnostics(
  d: GruProbDiagnostics,
  meanCalWins: number,
  meanCalLosses: number,
): void {
  const logitStd = d.rawLogit.std;
  const lines: string[] = [];

  if (Number.isFinite(logitStd) && logitStd < 0.2) {
    lines.push(
      "Raw sigmoid logits are tight (logit std < 0.2): the network output is collapsed before temperature.",
    );
  } else if (Number.isFinite(d.rawSigmoid.std) && d.rawSigmoid.std < 0.03) {
    lines.push(
      "Raw p has very low std (<0.03): scores sit in a narrow band in probability space.",
    );
  }

  if (
    Math.abs(d.fractionRawGteThreshold - d.fractionCalibratedGteThreshold) >
    0.05
  ) {
    lines.push(
      "Fraction above threshold differs materially between raw and calibrated — temperature and/or threshold strongly affect predicted labels.",
    );
  } else if (d.fractionPredAgreementRawVsCalibrated > 0.99) {
    lines.push(
      "Raw vs calibrated almost always agree on win/loss at this threshold — temperature is not flipping many decisions.",
    );
  }

  const sep = Math.abs(meanCalWins - meanCalLosses);
  if (sep < 0.02) {
    lines.push(
      "Calibrated p means are nearly identical for wins vs losses — little rank separation on this slice.",
    );
  }

  if (lines.length === 0) {
    lines.push(
      "No strong automated verdict: inspect deciles/histograms and compare raw vs calibrated spread.",
    );
  }

  console.log("Interpretation (heuristic)");
  for (const line of lines) {
    console.log(`  • ${line}`);
  }
  console.log("");
}

function printHelp(): void {
  console.log(
    `
GRU backtest on settled trades

  npm run backtest -- [flags]

Flags:
  ${OOS_FLAG.padEnd(22)} Validation-style tail only (time split = AI_MODEL_VALIDATION_SPLIT)
  ${THRESHOLD_PREFIX}0.68`.padEnd(22) +
      ` Decision threshold for predicted win
  ${LIMIT_PREFIX}500`.padEnd(22) +
      ` Cap to last N sequences
  ${SWEEP_FLAG.padEnd(22)} Threshold sweep (Trust P&L, in-bounds); default 0.50–0.90 step 0.05
  ${SWEEP_MIN_PREFIX}0.5`.padEnd(22) +
      ` Sweep grid minimum
  ${SWEEP_MAX_PREFIX}0.9`.padEnd(22) +
      ` Sweep grid maximum
  ${SWEEP_STEP_PREFIX}0.05`.padEnd(22) +
      ` Sweep step
  ${JSON_OUT_PREFIX}reports/gru-backtest.json`.padEnd(22) +
      ` Write JSON report

Env: AI_MODEL_* and AI_MODEL_DISABLE_FEATURE_GROUPS (match training for fair backtest)
`,
  );
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    printHelp();
    return;
  }

  ensureAdminApp();
  ensureBacktestFeatureEnv();
  const aiCfg = buildAiModelConfigFromEnv();
  const {
    oos,
    sweep,
    threshold: thresholdArg,
    limit,
    jsonOut,
    sweepMin,
    sweepMax,
    sweepStep,
  } = parseArgs(argv);
  const confidenceThreshold =
    thresholdArg !== null ? thresholdArg : aiCfg.confidenceThreshold;

  const [loaded, aiModelStatus] = await Promise.all([
    loadLatestGruInferenceModel(),
    loadAiModelStatus(),
  ]);
  if (!loaded) {
    console.error(
      "No persisted GRU found (Firestore aiModelStatus.latest missing or incomplete).",
    );
    process.exit(1);
  }
  const latestRun = aiModelStatus?.latest ?? null;
  const modelStoragePrefix =
    latestRun?.modelStoragePrefix && latestRun.modelStoragePrefix !== "not-persisted"
      ? latestRun.modelStoragePrefix
      : latestRun?.modelStoragePrefix ?? "unknown";
  const modelFeatures = latestRun?.features ?? [];

  const trades = await loadTrades();
  const rowCount = countRowsAfterDeadzone(trades, aiCfg.labelDeadzonePnl);
  if (rowCount < loaded.sequenceLength) {
    console.error(
      `Not enough settled trades after deadzone (have ${rowCount}, need at least sequenceLength=${loaded.sequenceLength}).`,
    );
    process.exit(1);
  }

  let minSequenceIndex = 0;
  if (oos) {
    minSequenceIndex = validationSplitMinSequenceIndex({
      settledAfterDeadzoneCount: rowCount,
      sequenceLength: loaded.sequenceLength,
      validationSplit: aiCfg.validationSplit,
    });
  }

  let rows = buildTrainingParityBacktestRows({
    trades,
    sequenceLength: loaded.sequenceLength,
    labelDeadzonePnl: aiCfg.labelDeadzonePnl,
    normalization: loaded.normalization,
    featureCount: loaded.featureCount,
    minSequenceIndex,
  });

  if (limit !== null && rows.length > limit) {
    rows = rows.slice(-limit);
  }

  console.log("GRU backtest (training-parity sequences)");
  console.log(`  modelVersion:          ${loaded.modelVersion}`);
  console.log(`  sequenceLength:        ${loaded.sequenceLength}`);
  console.log(`  calibrationTemp:       ${loaded.calibrationTemperature}`);
  console.log(`  labelDeadzonePnl:      ${aiCfg.labelDeadzonePnl}`);
  console.log(`  settled (deadzone rows): ${rowCount}`);
  console.log(
    `  sequences evaluated:   ${rows.length}${oos ? " (OOS tail)" : " (full history)"}`,
  );
  console.log(`  confidenceThreshold:   ${confidenceThreshold}`);
  console.log("");

  if (sweep) {
    await runThresholdSweep({
      loaded,
      rows,
      aiCfg,
      sweepMin,
      sweepMax,
      sweepStep,
      jsonOut,
    });
    return;
  }

  const result = await runGruBacktestOnSequences({
    loaded,
    rows,
    confidenceThreshold,
  });

  if (result.probDiagnostics) {
    printCalibrationDiagnostics(
      result.probDiagnostics,
      confidenceThreshold,
      loaded.calibrationTemperature,
    );
    const d = result.probDiagnostics;
    console.log("  Mean p by actual outcome");
    console.log(
      `    actual wins:   raw ${d.meanRawActualWins.toFixed(4)}  cal ${result.meanProbActualWins.toFixed(4)}`,
    );
    console.log(
      `    actual losses: raw ${d.meanRawActualLosses.toFixed(4)}  cal ${result.meanProbActualLosses.toFixed(4)}`,
    );
    console.log("");
    interpretDiagnostics(
      result.probDiagnostics,
      result.meanProbActualWins,
      result.meanProbActualLosses,
    );
  }

  const m = result.metrics;
  console.log("Metrics (actual win = P&L > 0, pred win = p >= threshold)");
  console.log(`  accuracy:           ${m.accuracy.toFixed(4)}`);
  console.log(`  balancedAccuracy:   ${m.balancedAccuracy.toFixed(4)}`);
  console.log(`  precision (win):    ${m.precision.toFixed(4)}`);
  console.log(`  recall (win):       ${m.recall.toFixed(4)}`);
  console.log(`  specificity:        ${m.specificity.toFixed(4)}`);
  console.log(`  auc:                ${m.auc.toFixed(4)}`);
  console.log(`  brier:              ${m.brier.toFixed(4)}`);
  console.log(`  prAucLoss:          ${m.prAucLoss.toFixed(4)}`);
  const pnl = result.totalSettlementPnl;
  const trust = result.trustPnlPredWin;
  console.log(
    `  trust P&L (pred-win @ ${confidenceThreshold}): ${trust >= 0 ? "+" : "−"}$${Math.abs(trust).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  );
  console.log(
    `  dataset P&L (all ${rows.length} rows, model-independent): ${pnl >= 0 ? "+" : "−"}$${Math.abs(pnl).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  );
  console.log("");
  console.log("Confusion (pred rows vs actual)");
  console.log(`  TP  FP     ${result.confusion.tp}  ${result.confusion.fp}`);
  console.log(`  FN  TN     ${result.confusion.fn}  ${result.confusion.tn}`);
  console.log("");

  const generatedAt = new Date().toISOString();
  const archivePayload = buildGruBacktestArchivePayload({
    capturedAt: generatedAt,
    aiCfg,
    loaded,
    modelStoragePrefix,
    features: modelFeatures,
    trainingRunSummary: latestRun,
    cli: {
      oos,
      limit,
      confidenceThreshold,
      thresholdOverridden: thresholdArg !== null,
    },
    slice: {
      settledRowsAfterDeadzone: rowCount,
      minSequenceIndex,
      sequencesEvaluated: rows.length,
      oos,
      limit,
    },
    result,
  });

  const archivePath = writeBacktestingResultsForModel(
    loaded.modelVersion,
    archivePayload,
    {
      at: new Date(generatedAt),
      sliceKey: backtestSliceKeyFromCli({
        oos,
        confidenceThreshold,
      }),
    },
  );
  console.log(`Wrote backtest archive to ${archivePath}`);

  if (jsonOut) {
    const abs = path.isAbsolute(jsonOut)
      ? jsonOut
      : path.resolve(process.cwd(), jsonOut);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(archivePayload, null, 2), "utf8");
    console.log(`Wrote ${abs}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

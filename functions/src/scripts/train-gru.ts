import { writeFileSync } from "fs";
import { resolve } from "path";
import type { AiModelRunSummary } from "../types";
import { buildGruTrainingConfigSnapshot } from "../gru/training/training-config-snapshot";
import {
  readArchivedValFpFnWeightedLoss,
  readArchivedValTpTnAmount,
} from "../gru/evaluation/loss-metrics";
import { trainAndPersistGruModel } from "../gru/training/trainer";
import { saveAiModelStatus } from "../persistence/firestore-persistence";
import { parseTrainGruCliArgs } from "./train-gru-cli";
import {
  writeTrainingResultsForModel,
  writeTrainingResultsMetricsFile,
} from "./train-gru-results";

const LATEST_SAVED_MODEL_METRICS_FILE = "latest-saved-model-metrics.json";
const MIN_VAL_RECALL = 0.25;
const MIN_VAL_SPECIFICITY = 0.05;
const ANSI_GREEN = "\x1b[32m";
const ANSI_RESET = "\x1b[0m";

type TrainedRun = NonNullable<
  Awaited<ReturnType<typeof trainAndPersistGruModel>>["run"]
>;

type MetricsByRunRow = {
  run: number;
  modelVersion: string;
  trainedAt: string;
  source: TrainedRun["source"];
  trainSamples: number;
  valSamples: number;
  valLoss: number;
  valAccuracy: number;
  valAuc: number;
  valPrecision: number;
  valRecall: number;
  valSpecificity: number;
  valPrAucLoss: number;
  valFpFnWeightedLoss: number;
  valTpTnAmount: number;
  valTrustPnl: number;
  valBrier: number;
  modelStoragePrefix: string;
};

function avg(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function valFpFnWeightedLossFromRun(run: TrainedRun): number {
  return (
    readArchivedValFpFnWeightedLoss(
      run as unknown as Record<string, unknown>,
    ) ?? 0
  );
}

function valTpTnAmountFromRun(run: TrainedRun): number {
  return (
    readArchivedValTpTnAmount(run as unknown as Record<string, unknown>) ?? 0
  );
}

function buildMetricsByRun(trainedRuns: TrainedRun[]): MetricsByRunRow[] {
  return trainedRuns.map((run, idx) => ({
    run: idx + 1,
    modelVersion: run.modelVersion,
    trainedAt: run.trainedAt,
    source: run.source,
    trainSamples: run.trainSamples,
    valSamples: run.valSamples,
    valLoss: Number(run.valLoss.toFixed(4)),
    valAccuracy: Number((run.valAccuracy * 100).toFixed(2)),
    valAuc: Number(run.valAuc.toFixed(4)),
    valPrecision: Number(run.valPrecision.toFixed(4)),
    valRecall: Number(run.valRecall.toFixed(4)),
    valSpecificity: Number((run.valSpecificity ?? 0).toFixed(4)),
    valPrAucLoss: Number((run.valPrAucLoss ?? 0).toFixed(4)),
    valFpFnWeightedLoss: Number(valFpFnWeightedLossFromRun(run).toFixed(2)),
    valTpTnAmount: Number(valTpTnAmountFromRun(run).toFixed(2)),
    valTrustPnl: Number((run.valTrustPnl ?? 0).toFixed(2)),
    valBrier: Number((run.valBrier ?? 0).toFixed(4)),
    modelStoragePrefix: run.modelStoragePrefix,
  }));
}

function buildTrainingMetricsSummary(
  runCount: number,
  metricsByRun: MetricsByRunRow[],
  trainedRuns: TrainedRun[],
  bestRun: { run: TrainedRun; index: number },
) {
  const avgValLoss = avg(trainedRuns.map((r) => r.valLoss));
  const avgValAccuracy = avg(trainedRuns.map((r) => r.valAccuracy));
  const avgValAuc = avg(trainedRuns.map((r) => r.valAuc));
  const avgValPrecision = avg(trainedRuns.map((r) => r.valPrecision));
  const avgValRecall = avg(trainedRuns.map((r) => r.valRecall));
  const avgValSpecificity = avg(trainedRuns.map((r) => r.valSpecificity ?? 0));
  const avgValPrAucLoss = avg(trainedRuns.map((r) => r.valPrAucLoss ?? 0));
  const avgValFpFnWeightedLoss = avg(
    trainedRuns.map((r) => valFpFnWeightedLossFromRun(r)),
  );
  const avgValTpTnAmount = avg(trainedRuns.map((r) => valTpTnAmountFromRun(r)));
  const avgValTrustPnl = avg(trainedRuns.map((r) => r.valTrustPnl ?? 0));
  const avgValBrier = avg(trainedRuns.map((r) => r.valBrier ?? 0));
  const avgTrainSamples = avg(trainedRuns.map((r) => r.trainSamples));
  const avgValSamples = avg(trainedRuns.map((r) => r.valSamples));

  return {
    runs: runCount,
    metricsByRun,
    winnerSelectionOrder: [
      `Guardrails: recall >= ${MIN_VAL_RECALL}, specificity >= ${MIN_VAL_SPECIFICITY} (fallback to all runs if none qualify)`,
      "Lower valFpFnWeightedLoss",
      "Higher valPrAucLoss",
      "Lower valLoss",
      "Lower valBrier",
    ],
    selectedBestRun: {
      run: bestRun.index + 1,
      modelVersion: bestRun.run.modelVersion,
      valPrAucLoss: Number((bestRun.run.valPrAucLoss ?? 0).toFixed(4)),
      valFpFnWeightedLoss: Number(
        valFpFnWeightedLossFromRun(bestRun.run).toFixed(2),
      ),
      valTpTnAmount: Number(valTpTnAmountFromRun(bestRun.run).toFixed(2)),
      valTrustPnl: Number((bestRun.run.valTrustPnl ?? 0).toFixed(2)),
      valLoss: Number(bestRun.run.valLoss.toFixed(4)),
    },
    averages: {
      trainSamples: Number(avgTrainSamples.toFixed(2)),
      valSamples: Number(avgValSamples.toFixed(2)),
      valLoss: Number(avgValLoss.toFixed(4)),
      valAccuracy: Number((avgValAccuracy * 100).toFixed(2)),
      valAuc: Number(avgValAuc.toFixed(4)),
      valPrecision: Number(avgValPrecision.toFixed(4)),
      valRecall: Number(avgValRecall.toFixed(4)),
      valSpecificity: Number(avgValSpecificity.toFixed(4)),
      valPrAucLoss: Number(avgValPrAucLoss.toFixed(4)),
      valFpFnWeightedLoss: Number(avgValFpFnWeightedLoss.toFixed(2)),
      valTpTnAmount: Number(avgValTpTnAmount.toFixed(2)),
      valTrustPnl: Number(avgValTrustPnl.toFixed(2)),
      valBrier: Number(avgValBrier.toFixed(4)),
    },
    bestRun: {
      run: bestRun.index + 1,
      modelVersion: bestRun.run.modelVersion,
      trainSamples: bestRun.run.trainSamples,
      valSamples: bestRun.run.valSamples,
      valLoss: Number(bestRun.run.valLoss.toFixed(4)),
      valAccuracy: Number((bestRun.run.valAccuracy * 100).toFixed(2)),
      valAuc: Number(bestRun.run.valAuc.toFixed(4)),
      valPrecision: Number(bestRun.run.valPrecision.toFixed(4)),
      valRecall: Number(bestRun.run.valRecall.toFixed(4)),
      valSpecificity: Number((bestRun.run.valSpecificity ?? 0).toFixed(4)),
      valPrAucLoss: Number((bestRun.run.valPrAucLoss ?? 0).toFixed(4)),
      valFpFnWeightedLoss: Number(
        valFpFnWeightedLossFromRun(bestRun.run).toFixed(2),
      ),
      valTpTnAmount: Number(valTpTnAmountFromRun(bestRun.run).toFixed(2)),
      valTrustPnl: Number((bestRun.run.valTrustPnl ?? 0).toFixed(2)),
      valBrier: Number((bestRun.run.valBrier ?? 0).toFixed(4)),
      modelStoragePrefix: bestRun.run.modelStoragePrefix,
    },
  };
}

function writeLatestSavedModelMetricsFile(payload: unknown): string {
  const outPath = resolve(process.cwd(), LATEST_SAVED_MODEL_METRICS_FILE);
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return outPath;
}

function buildMetricsArchivePayload(args: {
  savedAt: string;
  persistModelToStorage: boolean;
  randomSeeds: boolean;
  bestRun: AiModelRunSummary;
  trainedRuns: TrainedRun[];
  metricsSummary: ReturnType<typeof buildTrainingMetricsSummary>;
}) {
  const { bestRun, trainedRuns, metricsSummary, ...meta } = args;
  const trainingConfig = buildGruTrainingConfigSnapshot(args.savedAt);
  const runContexts = trainedRuns.map((run, index) => ({
    runIndex: index + 1,
    modelVersion: run.modelVersion,
    trainingSeed: run.trainingSeed,
    tensorflowBackend: run.tensorflowBackend ?? "unknown",
    trainingData: run.trainingDataSources,
  }));
  return {
    ...meta,
    trainingConfig,
    runContexts,
    restore: {
      modelVersion: bestRun.modelVersion,
      modelStoragePrefix: bestRun.modelStoragePrefix,
      trainingSeed: bestRun.trainingSeed,
      envRestore: trainingConfig.envRestore,
    },
    promotedRun: bestRun,
    ...metricsSummary,
  };
}

function pickBestRun(runs: TrainedRun[]): { run: TrainedRun; index: number } {
  if (runs.length === 0) {
    throw new Error("Cannot pick best run from an empty set.");
  }
  const passesGuardrails = (run: (typeof runs)[number]): boolean =>
    run.valRecall >= MIN_VAL_RECALL &&
    (run.valSpecificity ?? 0) >= MIN_VAL_SPECIFICITY;
  const scoreKey = (run: (typeof runs)[number]) => {
    const fpFn = readArchivedValFpFnWeightedLoss(
      run as unknown as Record<string, unknown>,
    );
    return {
      fpFnLoss: fpFn ?? Number.POSITIVE_INFINITY,
      prAucLoss: run.valPrAucLoss ?? 0,
      valLoss: run.valLoss,
      valBrier: run.valBrier ?? Number.POSITIVE_INFINITY,
    };
  };
  const isCandidateBetter = (
    candidate: (typeof runs)[number],
    incumbent: (typeof runs)[number],
  ): boolean => {
    const a = scoreKey(candidate);
    const b = scoreKey(incumbent);
    if (a.fpFnLoss !== b.fpFnLoss) return a.fpFnLoss < b.fpFnLoss;
    if (a.prAucLoss !== b.prAucLoss) return a.prAucLoss > b.prAucLoss;
    if (a.valLoss !== b.valLoss) return a.valLoss < b.valLoss;
    if (a.valBrier !== b.valBrier) return a.valBrier < b.valBrier;
    return false;
  };

  const guardrailEligible = runs
    .map((run, index) => ({ run, index }))
    .filter(({ run }) => passesGuardrails(run));
  const pool =
    guardrailEligible.length > 0
      ? guardrailEligible
      : runs.map((run, index) => ({ run, index }));
  let best = pool[0]!;
  for (let i = 1; i < pool.length; i++) {
    const candidate = pool[i]!;
    if (isCandidateBetter(candidate.run, best.run)) {
      best = candidate;
    }
  }
  return best;
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  const { runCount, persistModelToStorage, randomSeeds } =
    parseTrainGruCliArgs(rawArgs);
  const baseSeed = Math.floor(Date.now() % 2_147_483_647);
  const trainedRuns: TrainedRun[] = [];

  console.log(
    `GRU training mode: ${persistModelToStorage ? "persisting model artifacts to storage (--save)" : "no model persistence (metrics-only default)"}`,
  );
  console.log(`GRU iterations: ${runCount}`);
  console.log(`GRU random seeds: ${randomSeeds ? "enabled" : "disabled"}`);

  for (let i = 0; i < runCount; i++) {
    const runSeed = randomSeeds ? baseSeed + i : undefined;
    console.log(
      `${ANSI_GREEN}Starting GRU run ${i + 1}/${runCount}${runSeed !== undefined ? ` (seed=${runSeed})` : ""}...${ANSI_RESET}`,
    );
    const result = await trainAndPersistGruModel({
      source: "manual",
      persistModelToStorage,
      seed: runSeed,
    });

    if (result.status === "trained" && result.run) {
      trainedRuns.push(result.run);
      continue;
    }
    if (result.status === "skipped") {
      throw new Error(
        `GRU training run ${i + 1} skipped: ${result.reason ?? "unknown reason"}`,
      );
    }
    throw new Error(
      `GRU training run ${i + 1} failed: ${result.reason ?? "unknown reason"}`,
    );
  }

  if (trainedRuns.length !== runCount) {
    throw new Error(
      `Expected ${runCount} trained runs, received ${trainedRuns.length}`,
    );
  }

  const metricsByRun = buildMetricsByRun(trainedRuns);
  const bestRun = pickBestRun(trainedRuns);
  const metricsSummary = buildTrainingMetricsSummary(
    runCount,
    metricsByRun,
    trainedRuns,
    bestRun,
  );

  const savedAt = new Date().toISOString();
  const metricsArchive = buildMetricsArchivePayload({
    savedAt,
    persistModelToStorage,
    randomSeeds,
    bestRun: bestRun.run,
    trainedRuns,
    metricsSummary,
  });

  for (const run of trainedRuns) {
    if (run.modelVersion === bestRun.run.modelVersion) continue;
    const row = metricsByRun.find((r) => r.modelVersion === run.modelVersion);
    if (!row) continue;
    const perRunPath = writeTrainingResultsForModel(
      run.modelVersion,
      {
        savedAt,
        trainingConfig: metricsArchive.trainingConfig,
        restore: {
          modelVersion: run.modelVersion,
          modelStoragePrefix: run.modelStoragePrefix,
          trainingSeed: run.trainingSeed,
          envRestore: metricsArchive.trainingConfig.envRestore,
        },
        promotedRun: run,
        runMetrics: row,
      },
      { at: new Date(savedAt) },
    );
    console.log(`Wrote per-run training metrics to ${perRunPath}`);
  }

  const trainingResultsPath = writeTrainingResultsMetricsFile(metricsArchive, {
    at: new Date(savedAt),
  });
  console.log(`Wrote training metrics to ${trainingResultsPath}`);

  if (persistModelToStorage) {
    await saveAiModelStatus({
      enabled: true,
      latest: bestRun.run,
      lastError: null,
    });
    console.log(
      `Promoted best run ${bestRun.index + 1}/${runCount} as active model (${bestRun.run.modelVersion}).`,
    );
    const metricsPath = writeLatestSavedModelMetricsFile(metricsArchive);
    console.log(`Wrote saved-model metrics to ${metricsPath}`);
  }

  console.log(`GRU training complete (${runCount} runs)`);
  console.log(JSON.stringify(metricsSummary, null, 2));
}

void main();

import { trainAndPersistLstmModel } from "../ml/lstm-trainer";

const RUN_COUNT = 5;
const SAVE_MODEL_FLAG = "--save";

function avg(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const hasNpmSaveFlag = Object.prototype.hasOwnProperty.call(
    process.env,
    "npm_config_save",
  );
  const npmSaveValue = process.env["npm_config_save"];
  const saveFromNpmConfig =
    hasNpmSaveFlag && npmSaveValue !== "false" && npmSaveValue !== "0";
  const persistModelToStorage = args.has(SAVE_MODEL_FLAG) || saveFromNpmConfig;
  const trainedRuns: NonNullable<
    Awaited<ReturnType<typeof trainAndPersistLstmModel>>["run"]
  >[] = [];

  console.log(
    `LSTM training mode: ${persistModelToStorage ? "persisting model artifacts to storage (--save)" : "no model persistence (metrics-only default)"}`,
  );

  for (let i = 0; i < RUN_COUNT; i++) {
    console.log(`Starting LSTM run ${i + 1}/${RUN_COUNT}...`);
    const result = await trainAndPersistLstmModel({
      source: "manual",
      persistModelToStorage,
    });

    if (result.status === "trained" && result.run) {
      trainedRuns.push(result.run);
      continue;
    }
    if (result.status === "skipped") {
      throw new Error(
        `LSTM training run ${i + 1} skipped: ${result.reason ?? "unknown reason"}`,
      );
    }
    throw new Error(
      `LSTM training run ${i + 1} failed: ${result.reason ?? "unknown reason"}`,
    );
  }

  if (trainedRuns.length !== RUN_COUNT) {
    throw new Error(
      `Expected ${RUN_COUNT} trained runs, received ${trainedRuns.length}`,
    );
  }

  const metricsByRun = trainedRuns.map((run, idx) => ({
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
    modelStoragePrefix: run.modelStoragePrefix,
  }));

  const avgValLoss = avg(trainedRuns.map((r) => r.valLoss));
  const avgValAccuracy = avg(trainedRuns.map((r) => r.valAccuracy));
  const avgValAuc = avg(trainedRuns.map((r) => r.valAuc));
  const avgValPrecision = avg(trainedRuns.map((r) => r.valPrecision));
  const avgValRecall = avg(trainedRuns.map((r) => r.valRecall));
  const avgTrainSamples = avg(trainedRuns.map((r) => r.trainSamples));
  const avgValSamples = avg(trainedRuns.map((r) => r.valSamples));

  console.log("LSTM training complete (5 runs)");
  console.log(
    JSON.stringify(
      {
        runs: RUN_COUNT,
        metricsByRun,
        averages: {
          trainSamples: Number(avgTrainSamples.toFixed(2)),
          valSamples: Number(avgValSamples.toFixed(2)),
          valLoss: Number(avgValLoss.toFixed(4)),
          valAccuracy: Number((avgValAccuracy * 100).toFixed(2)),
          valAuc: Number(avgValAuc.toFixed(4)),
          valPrecision: Number(avgValPrecision.toFixed(4)),
          valRecall: Number(avgValRecall.toFixed(4)),
        },
      },
      null,
      2,
    ),
  );
}

void main();

import { trainAndPersistLstmModel } from "../ml/lstm-trainer";

async function main(): Promise<void> {
  const result = await trainAndPersistLstmModel({ source: "manual" });
  if (result.status === "trained" && result.run) {
    const run = result.run;
    console.log("LSTM training complete");
    console.log(
      JSON.stringify(
        {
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
        },
        null,
        2,
      ),
    );
    return;
  }
  if (result.status === "skipped") {
    console.log(`LSTM training skipped: ${result.reason ?? "unknown reason"}`);
    return;
  }
  throw new Error(`LSTM training failed: ${result.reason ?? "unknown reason"}`);
}

void main();

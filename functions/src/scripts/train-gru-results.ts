import {
  extractModelVersionFromPayload,
  formatResultsDateFolder,
  formatResultsTimeStem,
  resolveMetricsArchivePath,
  writeMetricsArchiveFile,
  writeModelVersionMetricsArchive,
} from "./ml-results-archive";

/** Under `functions/` cwd when invoked via `npm run train:gru`. */
export const TRAINING_RESULTS_DIR = "src/gru/reports/training";

export function writeTrainingResultsForModel(
  modelVersion: string,
  payload: unknown,
  args: { cwd?: string; at?: Date } = {},
): string {
  return writeModelVersionMetricsArchive({
    rootDir: TRAINING_RESULTS_DIR,
    modelVersion,
    kind: "gru-training",
    payload,
    cwd: args.cwd,
    at: args.at,
  });
}

/** Writes `src/gru/reports/training/<M-D-YYYY>/<modelVersion>.json` when version is present. */
export function writeTrainingResultsMetricsFile(
  payload: unknown,
  args: { cwd?: string; at?: Date; timeZone?: string } = {},
): string {
  const modelVersion =
    extractModelVersionFromPayload(payload) ??
    (payload as { promotedRun?: { modelVersion?: string } })?.promotedRun
      ?.modelVersion ??
    (payload as { bestRun?: { modelVersion?: string } })?.bestRun?.modelVersion;
  if (!modelVersion) {
    return writeMetricsArchiveFile(payload, {
      rootDir: TRAINING_RESULTS_DIR,
      fileStem: "model-metrics",
      ...args,
    });
  }
  return writeTrainingResultsForModel(modelVersion, payload, {
    cwd: args.cwd,
    at: args.at,
  });
}

export const formatTrainingResultsDateFolder = formatResultsDateFolder;
export const formatTrainingResultsTimeStem = formatResultsTimeStem;
export function resolveTrainingResultsMetricsPath(
  args: { cwd?: string; at?: Date; timeZone?: string } = {},
): string {
  return resolveMetricsArchivePath({
    rootDir: TRAINING_RESULTS_DIR,
    fileStem: "model-metrics",
    ...args,
  });
}

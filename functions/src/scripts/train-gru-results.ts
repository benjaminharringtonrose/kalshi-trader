import {
  formatResultsDateFolder,
  formatResultsTimeStem,
  resolveMetricsArchivePath,
  writeMetricsArchiveFile,
} from "./ml-results-archive";

/** Under `functions/` cwd when invoked via `npm run train:gru`. */
export const TRAINING_RESULTS_DIR = "training-results";

const FILE_STEM = "model-metrics";

/** @deprecated Use `formatResultsDateFolder` from `ml-results-archive`. */
export const formatTrainingResultsDateFolder = formatResultsDateFolder;

/** @deprecated Use `formatResultsTimeStem` from `ml-results-archive`. */
export const formatTrainingResultsTimeStem = formatResultsTimeStem;

export function resolveTrainingResultsMetricsPath(
  args: { cwd?: string; at?: Date; timeZone?: string } = {},
): string {
  return resolveMetricsArchivePath({
    rootDir: TRAINING_RESULTS_DIR,
    fileStem: FILE_STEM,
    ...args,
  });
}

export function writeTrainingResultsMetricsFile(
  payload: unknown,
  args: { cwd?: string; at?: Date; timeZone?: string } = {},
): string {
  return writeMetricsArchiveFile(payload, {
    rootDir: TRAINING_RESULTS_DIR,
    fileStem: FILE_STEM,
    ...args,
  });
}

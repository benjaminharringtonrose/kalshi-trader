import {
  formatResultsDateFolder,
  formatResultsTimeStem,
  resolveMetricsArchivePath,
  writeMetricsArchiveFile,
} from "./ml-results-archive";

/** Under `functions/` cwd when invoked via `npm run backtest`. */
export const BACKTESTING_RESULTS_DIR = "backtesting-results";

const FILE_STEM = "backtest-metrics";

export const formatBacktestingResultsDateFolder = formatResultsDateFolder;
export const formatBacktestingResultsTimeStem = formatResultsTimeStem;

export function resolveBacktestingResultsMetricsPath(
  args: { cwd?: string; at?: Date; timeZone?: string } = {},
): string {
  return resolveMetricsArchivePath({
    rootDir: BACKTESTING_RESULTS_DIR,
    fileStem: FILE_STEM,
    ...args,
  });
}

export function writeBacktestingResultsMetricsFile(
  payload: unknown,
  args: { cwd?: string; at?: Date; timeZone?: string } = {},
): string {
  return writeMetricsArchiveFile(payload, {
    rootDir: BACKTESTING_RESULTS_DIR,
    fileStem: FILE_STEM,
    ...args,
  });
}

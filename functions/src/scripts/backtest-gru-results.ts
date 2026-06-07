import { mkdirSync, writeFileSync } from "fs";
import { dirname } from "path";
import {
  extractModelVersionFromPayload,
  formatResultsDateFolder,
  formatResultsTimeStem,
  inferBacktestSliceKey,
  resolveMetricsArchivePath,
  writeModelVersionMetricsArchive,
} from "./ml-results-archive";

/** Under `functions/` cwd when invoked via `npm run backtest`. */
export const BACKTESTING_RESULTS_DIR = "src/gru/reports/backtesting";

export function backtestSliceKeyFromCli(args: {
  oos: boolean;
  confidenceThreshold: number;
}): string {
  const prefix = args.oos ? "oos" : "full";
  return `${prefix}@${args.confidenceThreshold}`;
}

export function writeBacktestingResultsForModel(
  modelVersion: string,
  payload: unknown,
  args: {
    cwd?: string;
    at?: Date;
    sliceKey?: string;
  } = {},
): string {
  const sliceKey =
    args.sliceKey ??
    (process.env["GRU_BACKTEST_SLICE_KEY"]?.trim() ||
      inferBacktestSliceKey(payload));
  return writeModelVersionMetricsArchive({
    rootDir: BACKTESTING_RESULTS_DIR,
    modelVersion,
    kind: "gru-backtest",
    payload,
    cwd: args.cwd,
    at: args.at,
    sliceKey,
  });
}

/** Writes `src/gru/reports/backtesting/<M-D-YYYY>/<modelVersion>.json` when version is present. */
export function writeBacktestingResultsMetricsFile(
  payload: unknown,
  args: { cwd?: string; at?: Date; timeZone?: string } = {},
): string {
  const modelVersion = extractModelVersionFromPayload(payload);
  if (!modelVersion) {
    const outPath = resolveMetricsArchivePath({
      rootDir: BACKTESTING_RESULTS_DIR,
      fileStem: "backtest-metrics",
      ...args,
    });
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    return outPath;
  }
  return writeBacktestingResultsForModel(modelVersion, payload, {
    cwd: args.cwd,
    at: args.at,
  });
}

export const formatBacktestingResultsDateFolder = formatResultsDateFolder;
export const formatBacktestingResultsTimeStem = formatResultsTimeStem;
export function resolveBacktestingResultsMetricsPath(
  args: { cwd?: string; at?: Date; timeZone?: string } = {},
): string {
  return resolveMetricsArchivePath({
    rootDir: BACKTESTING_RESULTS_DIR,
    fileStem: "backtest-metrics",
    ...args,
  });
}

/** CLI flags for `npm run train:gru` (see `train-gru.ts`). */

export const DEFAULT_RUN_COUNT = 5;
export const SAVE_MODEL_FLAG = "--save";
export const RANDOM_FLAG = "--random";

/** Long form kept for compatibility; prefer `--i=N`. */
export const ITERATIONS_FLAG_PREFIXES = ["--iterations=", "--i="] as const;

export interface ParsedTrainGruCli {
  runCount: number;
  persistModelToStorage: boolean;
  randomSeeds: boolean;
  /** Raw argv token that set run count, if any. */
  iterationsArg?: string;
}

export function findIterationsArg(rawArgs: string[]): string | undefined {
  for (const prefix of ITERATIONS_FLAG_PREFIXES) {
    const found = rawArgs.find((arg) => arg.startsWith(prefix));
    if (found) return found;
  }
  return undefined;
}

export function parseRunCountFromIterationsArg(
  iterationsArg: string,
): number | null {
  for (const prefix of ITERATIONS_FLAG_PREFIXES) {
    if (iterationsArg.startsWith(prefix)) {
      const n = Number.parseInt(iterationsArg.slice(prefix.length), 10);
      return Number.isFinite(n) ? n : null;
    }
  }
  return null;
}

export function parseTrainGruCliArgs(rawArgs: string[]): ParsedTrainGruCli {
  const args = new Set(rawArgs);
  const iterationsArg = findIterationsArg(rawArgs);
  const parsedIterations = iterationsArg
    ? parseRunCountFromIterationsArg(iterationsArg)
    : null;
  const runCount =
    parsedIterations !== null && parsedIterations > 0
      ? parsedIterations
      : DEFAULT_RUN_COUNT;

  if (iterationsArg && (parsedIterations === null || parsedIterations <= 0)) {
    throw new Error(
      `Invalid iterations flag: "${iterationsArg}". Use --i=N or --iterations=N with a positive integer.`,
    );
  }

  const hasNpmSaveFlag = Object.prototype.hasOwnProperty.call(
    process.env,
    "npm_config_save",
  );
  const npmSaveValue = process.env["npm_config_save"];
  const saveFromNpmConfig =
    hasNpmSaveFlag && npmSaveValue !== "false" && npmSaveValue !== "0";

  return {
    runCount,
    persistModelToStorage: args.has(SAVE_MODEL_FLAG) || saveFromNpmConfig,
    randomSeeds: args.has(RANDOM_FLAG),
    iterationsArg,
  };
}

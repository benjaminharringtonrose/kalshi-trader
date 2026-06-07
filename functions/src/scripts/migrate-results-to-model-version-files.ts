/**
 * One-time migration: move dated `backtest-metrics-*.json` / `model-metrics-*.json`
 * into `src/gru/reports/backtesting/<M-D-YYYY>/<modelVersion>.json` and
 * `src/gru/reports/training/<M-D-YYYY>/<modelVersion>.json`.
 *
 * Usage: cd functions && npm run migrate:results-names [-- --dry-run]
 */
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from "fs";
import { join, relative } from "path";
import { BACKTESTING_RESULTS_DIR } from "./backtest-gru-results";
import { TRAINING_RESULTS_DIR } from "./train-gru-results";
import {
  extractModelVersionFromPayload,
  inferBacktestSliceKey,
  reorganizeFlatModelVersionArchives,
  writeModelVersionMetricsArchive,
} from "./ml-results-archive";

function listLegacyJsonFiles(rootDir: string, cwd: string): string[] {
  const base = join(cwd, rootDir);
  if (!existsSync(base)) return [];
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
        continue;
      }
      if (!name.endsWith(".json")) continue;
      if (/^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.json$/i.test(name)) continue;
      if (name.startsWith("backtest-metrics") || name.startsWith("model-metrics")) {
        out.push(full);
      }
    }
  };
  walk(base);
  return out.sort();
}

function migrateFile(args: {
  filePath: string;
  rootDir: string;
  kind: "gru-backtest" | "gru-training";
  cwd: string;
  dryRun: boolean;
}): string | null {
  let payload: unknown;
  try {
    payload = JSON.parse(readFileSync(args.filePath, "utf8")) as unknown;
  } catch {
    console.warn(`Skipping unreadable: ${args.filePath}`);
    return null;
  }
  const modelVersion = extractModelVersionFromPayload(payload);
  if (!modelVersion) {
    console.warn(`Skipping (no modelVersion): ${args.filePath}`);
    return null;
  }
  const rel = relative(args.cwd, args.filePath);
  const sliceKey =
    args.kind === "gru-backtest" ? inferBacktestSliceKey(payload) : undefined;
  if (!args.dryRun) {
    writeModelVersionMetricsArchive({
      rootDir: args.rootDir,
      modelVersion,
      kind: args.kind,
      payload,
      cwd: args.cwd,
      sliceKey,
      migratedFrom: rel,
    });
    try {
      unlinkSync(args.filePath);
    } catch (err) {
      console.warn(`Could not delete ${rel}:`, err);
    }
  }
  return modelVersion;
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const cwd = process.cwd();
  let migrated = 0;

  for (const file of listLegacyJsonFiles(BACKTESTING_RESULTS_DIR, cwd)) {
    const v = migrateFile({
      filePath: file,
      rootDir: BACKTESTING_RESULTS_DIR,
      kind: "gru-backtest",
      cwd,
      dryRun,
    });
    if (v) {
      migrated++;
      console.log(
        `${dryRun ? "[dry-run] " : ""}backtest ${v} <- ${relative(cwd, file)}`,
      );
    }
  }

  for (const file of listLegacyJsonFiles(TRAINING_RESULTS_DIR, cwd)) {
    const v = migrateFile({
      filePath: file,
      rootDir: TRAINING_RESULTS_DIR,
      kind: "gru-training",
      cwd,
      dryRun,
    });
    if (v) {
      migrated++;
      console.log(
        `${dryRun ? "[dry-run] " : ""}training ${v} <- ${relative(cwd, file)}`,
      );
    }
  }

  const reorganized =
    (dryRun ? 0 : reorganizeFlatModelVersionArchives({ rootDir: BACKTESTING_RESULTS_DIR, cwd })) +
    (dryRun ? 0 : reorganizeFlatModelVersionArchives({ rootDir: TRAINING_RESULTS_DIR, cwd }));

  console.log(
    `${dryRun ? "Would migrate" : "Migrated"} ${migrated} legacy file(s). Layout: ${BACKTESTING_RESULTS_DIR}/<M-D-YYYY>/<modelVersion>.json`,
  );
  if (!dryRun && reorganized > 0) {
    console.log(`Reorganized ${reorganized} flat archive(s) into date folders.`);
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { writeFileSync } from "fs";
import { resolve } from "path";
import { spawnSync } from "child_process";
import {
  AI_FEATURE_NAMES,
  AI_FEATURE_GROUPS,
  DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS,
} from "../ml/lstm-features";

type TrainOutput = {
  bestRun?: Record<string, unknown>;
  metricsByRun?: Array<Record<string, unknown>>;
  selectedBestRun?: Record<string, unknown>;
};

type AblationRow = {
  mode: "baseline" | "flip";
  feature: string;
  defaultEnabled: boolean;
  disabledGroups: string;
  disabledFeatures: string;
  valAuc: number | null;
  valLoss: number | null;
  valFpFnWeightedLoss: number | null;
  valTrustPnl: number | null;
};

function parseFinalJson(stdout: string): TrainOutput {
  const marker = "LSTM training complete";
  const markerIdx = stdout.lastIndexOf(marker);
  if (markerIdx < 0) {
    throw new Error("Could not find final training marker in output.");
  }
  const tail = stdout.slice(markerIdx);
  const jsonStart = tail.indexOf("{");
  const jsonEnd = tail.lastIndexOf("}");
  if (jsonStart < 0 || jsonEnd < 0 || jsonEnd <= jsonStart) {
    throw new Error("Could not parse final JSON block from training output.");
  }
  return JSON.parse(tail.slice(jsonStart, jsonEnd + 1)) as TrainOutput;
}

function metricNumber(obj: Record<string, unknown> | undefined, key: string): number | null {
  const v = obj?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function runSingleTrain(args: {
  disabledGroups: string;
  disabledFeatures: string;
  iterations: number;
}): TrainOutput {
  const env = {
    ...process.env,
    AI_MODEL_DISABLE_FEATURE_GROUPS: args.disabledGroups,
    AI_MODEL_DISABLE_FEATURES: args.disabledFeatures,
  };
  const result = spawnSync(
    "npm",
    ["run", "train:lstm", "--", `--iterations=${args.iterations}`],
    {
    env,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    },
  );
  if (result.status !== 0) {
    throw new Error(
      `train-lstm failed (exit ${result.status ?? "unknown"}):\n${result.stderr || result.stdout}`,
    );
  }
  return parseFinalJson(result.stdout);
}

function toCsv(set: Set<string>): string {
  return [...set].join(",");
}

function defaultDisabledGroups(): Set<string> {
  return new Set(
    DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS.split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  );
}

function rowFromRun(args: {
  mode: "baseline" | "flip";
  feature: string;
  defaultEnabled: boolean;
  disabledGroups: string;
  disabledFeatures: string;
  run: TrainOutput;
}): AblationRow {
  const best =
    args.run.bestRun ??
    args.run.metricsByRun?.[0] ??
    args.run.selectedBestRun ??
    undefined;
  return {
    mode: args.mode,
    feature: args.feature,
    defaultEnabled: args.defaultEnabled,
    disabledGroups: args.disabledGroups,
    disabledFeatures: args.disabledFeatures,
    valAuc: metricNumber(best, "valAuc"),
    valLoss: metricNumber(best, "valLoss"),
    valFpFnWeightedLoss:
      metricNumber(best, "valFpFnWeightedLoss") ??
      metricNumber(best, "valFnPnlWeightedLoss") ??
      metricNumber(best, "valFnPnlWeightedCost"),
    valTrustPnl: metricNumber(best, "valTrustPnl"),
  };
}

function printSummary(rows: AblationRow[]): void {
  const header =
    "| Feature | Flip | valAuc | valLoss | valFpFnWeightedLoss | valTrustPnl |";
  const sep = "|---|---:|---:|---:|---:|---:|";
  console.log("");
  console.log(header);
  console.log(sep);
  for (const row of rows) {
    console.log(
      `| ${row.feature} | ${row.defaultEnabled ? "disable" : "enable"} | ${row.valAuc ?? "n/a"} | ${row.valLoss ?? "n/a"} | ${row.valFpFnWeightedLoss ?? "n/a"} | ${row.valTrustPnl ?? "n/a"} |`,
    );
  }
  console.log("");
}

function main(): void {
  const baseDisabledGroups = defaultDisabledGroups();
  const rows: AblationRow[] = [];

  console.log("Running baseline (default feature config, 5 iterations)...");
  const baselineRun = runSingleTrain({
    disabledGroups: toCsv(baseDisabledGroups),
    disabledFeatures: "",
    iterations: 5,
  });
  rows.push(
    rowFromRun({
      mode: "baseline",
      feature: "__baseline__",
      defaultEnabled: true,
      disabledGroups: toCsv(baseDisabledGroups),
      disabledFeatures: "",
      run: baselineRun,
    }),
  );

  for (const feature of AI_FEATURE_NAMES) {
    const group = AI_FEATURE_GROUPS[feature];
    const enabledByDefault =
      group === "core" || !baseDisabledGroups.has(group);

    const disabledGroups = new Set(baseDisabledGroups);
    const disabledFeatures = new Set<string>();

    if (enabledByDefault) {
      disabledFeatures.add(feature);
    } else {
      disabledGroups.delete(group);
      for (const maybePeer of AI_FEATURE_NAMES) {
        if (
          maybePeer !== feature &&
          AI_FEATURE_GROUPS[maybePeer] === group
        ) {
          disabledFeatures.add(maybePeer);
        }
      }
    }

    console.log(
      `Ablation ${feature}: ${enabledByDefault ? "disable" : "enable"} (1 iteration)`,
    );
    const run = runSingleTrain({
      disabledGroups: toCsv(disabledGroups),
      disabledFeatures: toCsv(disabledFeatures),
      iterations: 1,
    });
    rows.push(
      rowFromRun({
        mode: "flip",
        feature,
        defaultEnabled: enabledByDefault,
        disabledGroups: toCsv(disabledGroups),
        disabledFeatures: toCsv(disabledFeatures),
        run,
      }),
    );
  }

  const outPath = resolve(process.cwd(), ".lstm-ablation-results.jsonl");
  writeFileSync(outPath, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  console.log(`Saved ablation rows to ${outPath}`);
  printSummary(rows.filter((r) => r.mode === "flip"));
}

main();

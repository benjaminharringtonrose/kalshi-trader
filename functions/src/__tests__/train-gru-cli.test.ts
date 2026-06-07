import { describe, expect, it } from "vitest";
import { BACKTESTING_RESULTS_DIR } from "../scripts/backtest-gru-results";
import { resolveModelVersionMetricsPath } from "../scripts/ml-results-archive";
import {
  formatTrainingResultsDateFolder,
  formatTrainingResultsTimeStem,
  TRAINING_RESULTS_DIR,
} from "../scripts/train-gru-results";
import {
  DEFAULT_RUN_COUNT,
  findIterationsArg,
  parseRunCountFromIterationsArg,
  parseTrainGruCliArgs,
} from "../scripts/train-gru-cli";

describe("train-gru CLI", () => {
  it("defaults run count when no iterations flag", () => {
    expect(parseTrainGruCliArgs([]).runCount).toBe(DEFAULT_RUN_COUNT);
  });

  it("parses --i=N", () => {
    expect(parseTrainGruCliArgs(["--i=1"]).runCount).toBe(1);
    expect(findIterationsArg(["--save", "--i=3"])).toBe("--i=3");
  });

  it("parses --iterations=N", () => {
    expect(parseTrainGruCliArgs(["--iterations=2"]).runCount).toBe(2);
  });

  it("prefers --iterations= over --i= when both are present", () => {
    expect(parseTrainGruCliArgs(["--i=1", "--iterations=4"]).runCount).toBe(4);
  });

  it("rejects invalid iteration values", () => {
    expect(() => parseTrainGruCliArgs(["--i=0"])).toThrow(/positive integer/i);
    expect(() => parseTrainGruCliArgs(["--i=abc"])).toThrow(/positive integer/i);
  });

  it("parseRunCountFromIterationsArg handles both prefixes", () => {
    expect(parseRunCountFromIterationsArg("--i=7")).toBe(7);
    expect(parseRunCountFromIterationsArg("--iterations=7")).toBe(7);
  });

  it("detects --save and --random", () => {
    const parsed = parseTrainGruCliArgs(["--i=1", "--save", "--random"]);
    expect(parsed.persistModelToStorage).toBe(true);
    expect(parsed.randomSeeds).toBe(true);
  });
});

describe("training-results paths", () => {
  it("formats date folder and time stem in America/New_York", () => {
    const at = new Date("2026-05-30T16:19:00.000Z");
    expect(formatTrainingResultsDateFolder(at)).toBe("5-30-2026");
    expect(formatTrainingResultsTimeStem(at)).toBe("12-19");
  });

  it("resolves training archive path under date folder from model version", () => {
    const p = resolveModelVersionMetricsPath({
      rootDir: TRAINING_RESULTS_DIR,
      modelVersion: "2026-05-31-f69a03d3",
      cwd: "/tmp/gru-test",
    });
    expect(p).toBe(
      `/tmp/gru-test/${TRAINING_RESULTS_DIR}/5-31-2026/2026-05-31-f69a03d3.json`,
    );
  });

  it("resolves backtesting archive path under date folder from model version", () => {
    const p = resolveModelVersionMetricsPath({
      rootDir: BACKTESTING_RESULTS_DIR,
      modelVersion: "2026-05-31-2cebf7ad",
      cwd: "/tmp/gru-test",
    });
    expect(p).toBe(
      `/tmp/gru-test/${BACKTESTING_RESULTS_DIR}/5-31-2026/2026-05-31-2cebf7ad.json`,
    );
  });
});

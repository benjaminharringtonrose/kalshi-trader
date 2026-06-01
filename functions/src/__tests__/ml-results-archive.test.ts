import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  assertSafeModelVersionFileName,
  extractModelVersionFromPayload,
  formatResultsDateFolderFromModelVersion,
  inferBacktestSliceKey,
  readModelVersionArchiveIfExists,
  resolveModelVersionMetricsPath,
  writeModelVersionMetricsArchive,
} from "../scripts/ml-results-archive";

describe("ml-results-archive", () => {
  it("validates model version file names", () => {
    expect(() =>
      assertSafeModelVersionFileName("2026-05-31-f69a03d3"),
    ).not.toThrow();
    expect(() => assertSafeModelVersionFileName("../evil")).toThrow();
  });

  it("maps model version date to results date folder", () => {
    expect(formatResultsDateFolderFromModelVersion("2026-05-31-f69a03d3")).toBe(
      "5-31-2026",
    );
    expect(formatResultsDateFolderFromModelVersion("2026-06-01-98abaab9")).toBe(
      "6-1-2026",
    );
  });

  it("writes backtesting-results/<date>/<modelVersion>.json with slices", () => {
    const cwd = mkdtempSync(join(tmpdir(), "gru-archive-"));
    try {
      const version = "2026-05-31-f69a03d3";
      const payload068 = {
        restore: { modelVersion: version, confidenceThreshold: 0.68 },
        backtestConfig: {
          cli: { oos: false, confidenceThreshold: 0.68 },
        },
        result: { metrics: { auc: 0.86 } },
      };
      writeModelVersionMetricsArchive({
        rootDir: "backtesting-results",
        modelVersion: version,
        kind: "gru-backtest",
        payload: payload068,
        cwd,
        sliceKey: "full@0.68",
      });
      const path = resolveModelVersionMetricsPath({
        rootDir: "backtesting-results",
        modelVersion: version,
        cwd,
      });
      expect(path).toBe(
        join(
          cwd,
          "backtesting-results",
          "5-31-2026",
          "2026-05-31-f69a03d3.json",
        ),
      );
      const env = readModelVersionArchiveIfExists(path);
      expect(env?.modelVersion).toBe(version);
      expect(env?.slices?.["full@0.68"]).toBeDefined();
      expect(inferBacktestSliceKey(payload068)).toBe("full@0.68");
      expect(extractModelVersionFromPayload(payload068)).toBe(version);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});

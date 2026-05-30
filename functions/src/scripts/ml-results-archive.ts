import { existsSync, mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";

export const RESULTS_TIME_ZONE = "America/New_York";

/** `5-30-2026` (month-day-year, no zero-padding). */
export function formatResultsDateFolder(
  at: Date,
  timeZone: string = RESULTS_TIME_ZONE,
): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "numeric",
    day: "numeric",
    year: "numeric",
  }).formatToParts(at);
  const month = parts.find((p) => p.type === "month")?.value ?? "1";
  const day = parts.find((p) => p.type === "day")?.value ?? "1";
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  return `${month}-${day}-${year}`;
}

/** `12-19` (hour-minute in 24h; minute zero-padded). */
export function formatResultsTimeStem(
  at: Date,
  timeZone: string = RESULTS_TIME_ZONE,
): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(at);
  const hour = parts.find((p) => p.type === "hour")?.value ?? "0";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hour}-${minute}`;
}

export function resolveMetricsArchivePath(args: {
  rootDir: string;
  fileStem: string;
  cwd?: string;
  at?: Date;
  timeZone?: string;
}): string {
  const cwd = args.cwd ?? process.cwd();
  const at = args.at ?? new Date();
  const timeZone = args.timeZone ?? RESULTS_TIME_ZONE;
  const dateFolder = formatResultsDateFolder(at, timeZone);
  const timeStem = formatResultsTimeStem(at, timeZone);
  const baseName = `${args.fileStem}-${timeStem}`;
  const dir = join(cwd, args.rootDir, dateFolder);
  let candidate = join(dir, `${baseName}.json`);
  let suffix = 2;
  while (existsSync(candidate)) {
    candidate = join(dir, `${baseName}-${suffix}.json`);
    suffix += 1;
  }
  return candidate;
}

export function writeMetricsArchiveFile(
  payload: unknown,
  args: {
    rootDir: string;
    fileStem: string;
    cwd?: string;
    at?: Date;
    timeZone?: string;
  },
): string {
  const outPath = resolveMetricsArchivePath(args);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return outPath;
}

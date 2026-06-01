import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "fs";
import { dirname, join } from "path";

export const RESULTS_TIME_ZONE = "America/New_York";

export const MODEL_VERSION_ARCHIVE_SCHEMA_VERSION = 2;

export type ModelVersionArchiveKind = "gru-backtest" | "gru-training";

export interface ModelVersionArchiveEnvelope {
  schemaVersion: typeof MODEL_VERSION_ARCHIVE_SCHEMA_VERSION;
  kind: ModelVersionArchiveKind;
  modelVersion: string;
  updatedAt: string;
  /** Most recent single payload (backtest archive or training bundle). */
  latest?: unknown;
  /** Named backtest slices, e.g. `full@0.68`, `oos@0.68`. */
  slices?: Record<string, unknown>;
  /** Prior timestamped archives merged during migration. */
  migratedFrom?: string[];
}

const MODEL_VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}$/i;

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

export function assertSafeModelVersionFileName(modelVersion: string): void {
  const v = modelVersion.trim();
  if (!MODEL_VERSION_PATTERN.test(v)) {
    throw new Error(
      `Invalid modelVersion for results file name: "${modelVersion}" (expected YYYY-MM-DD-xxxxxxxx)`,
    );
  }
}

/** `2026-05-31-abc` → `5-31-2026` (same M-D-YYYY folders as legacy archives). */
export function formatResultsDateFolderFromModelVersion(
  modelVersion: string,
): string {
  assertSafeModelVersionFileName(modelVersion);
  const [year, month, day] = modelVersion
    .slice(0, 10)
    .split("-")
    .map((x) => Number.parseInt(x, 10));
  return `${month}-${day}-${year}`;
}

export function resolveModelVersionMetricsPath(args: {
  rootDir: string;
  modelVersion: string;
  cwd?: string;
}): string {
  assertSafeModelVersionFileName(args.modelVersion);
  const cwd = args.cwd ?? process.cwd();
  const version = args.modelVersion.trim();
  const dateFolder = formatResultsDateFolderFromModelVersion(version);
  return join(cwd, args.rootDir, dateFolder, `${version}.json`);
}

/** Flat layout from an earlier migration (`<root>/<modelVersion>.json`). */
export function resolveFlatModelVersionMetricsPath(args: {
  rootDir: string;
  modelVersion: string;
  cwd?: string;
}): string {
  assertSafeModelVersionFileName(args.modelVersion);
  const cwd = args.cwd ?? process.cwd();
  return join(cwd, args.rootDir, `${args.modelVersion.trim()}.json`);
}

export function findExistingModelVersionArchivePath(args: {
  rootDir: string;
  modelVersion: string;
  cwd?: string;
}): string | null {
  const dated = resolveModelVersionMetricsPath(args);
  if (existsSync(dated)) return dated;
  const flat = resolveFlatModelVersionMetricsPath(args);
  if (existsSync(flat)) return flat;
  return null;
}

export function readModelVersionArchiveIfExists(
  filePath: string,
): ModelVersionArchiveEnvelope | null {
  if (!existsSync(filePath)) return null;
  try {
    const raw = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as ModelVersionArchiveEnvelope;
    if (
      parsed?.schemaVersion === MODEL_VERSION_ARCHIVE_SCHEMA_VERSION &&
      typeof parsed.modelVersion === "string"
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractModelVersionFromPayload(
  payload: unknown,
): string | null {
  if (!payload || typeof payload !== "object") return null;
  const o = payload as Record<string, unknown>;
  if (o.schemaVersion === MODEL_VERSION_ARCHIVE_SCHEMA_VERSION) {
    const env = o as unknown as ModelVersionArchiveEnvelope;
    if (typeof env.modelVersion === "string") return env.modelVersion;
    const latest = env.latest as Record<string, unknown> | undefined;
    if (latest) return extractModelVersionFromPayload(latest);
  }
  const restore = o.restore as Record<string, unknown> | undefined;
  if (typeof restore?.modelVersion === "string") return restore.modelVersion;
  const backtestConfig = o.backtestConfig as Record<string, unknown> | undefined;
  const model = backtestConfig?.model as Record<string, unknown> | undefined;
  if (typeof model?.modelVersion === "string") return model.modelVersion;
  const promotedRun = o.promotedRun as Record<string, unknown> | undefined;
  if (typeof promotedRun?.modelVersion === "string") return promotedRun.modelVersion;
  const bestRun = o.bestRun as Record<string, unknown> | undefined;
  if (typeof bestRun?.modelVersion === "string") return bestRun.modelVersion;
  return null;
}

export function inferBacktestSliceKey(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "full@unknown";
  const o = payload as Record<string, unknown>;
  const cli = (o.cli ??
    (o.backtestConfig as Record<string, unknown> | undefined)?.cli) as
    | Record<string, unknown>
    | undefined;
  const oos = cli?.oos === true;
  const threshold =
    typeof cli?.confidenceThreshold === "number"
      ? cli.confidenceThreshold
      : typeof (o.restore as Record<string, unknown> | undefined)
            ?.confidenceThreshold === "number"
        ? ((o.restore as Record<string, unknown>).confidenceThreshold as number)
        : 0.78;
  const prefix = oos ? "oos" : "full";
  return `${prefix}@${threshold}`;
}

export function buildModelVersionArchiveEnvelope(args: {
  kind: ModelVersionArchiveKind;
  modelVersion: string;
  updatedAt: string;
  payload: unknown;
  sliceKey?: string;
  existing?: ModelVersionArchiveEnvelope | null;
  migratedFrom?: string;
}): ModelVersionArchiveEnvelope {
  const slices: Record<string, unknown> = {
    ...(args.existing?.slices ?? {}),
  };
  if (args.sliceKey) {
    slices[args.sliceKey] = args.payload;
  }
  const migratedFrom = [...(args.existing?.migratedFrom ?? [])];
  if (args.migratedFrom) migratedFrom.push(args.migratedFrom);

  return {
    schemaVersion: MODEL_VERSION_ARCHIVE_SCHEMA_VERSION,
    kind: args.kind,
    modelVersion: args.modelVersion,
    updatedAt: args.updatedAt,
    latest: args.payload,
    ...(Object.keys(slices).length > 0 ? { slices } : {}),
    ...(migratedFrom.length > 0 ? { migratedFrom } : {}),
  };
}

export function writeModelVersionMetricsArchive(args: {
  rootDir: string;
  modelVersion: string;
  kind: ModelVersionArchiveKind;
  payload: unknown;
  cwd?: string;
  sliceKey?: string;
  at?: Date;
  migratedFrom?: string;
}): string {
  const cwd = args.cwd ?? process.cwd();
  const version = args.modelVersion.trim();
  const outPath = resolveModelVersionMetricsPath({
    rootDir: args.rootDir,
    modelVersion: version,
    cwd,
  });
  mkdirSync(dirname(outPath), { recursive: true });
  const existingPath = findExistingModelVersionArchivePath({
    rootDir: args.rootDir,
    modelVersion: version,
    cwd,
  });
  const existing = existingPath
    ? readModelVersionArchiveIfExists(existingPath)
    : null;
  const updatedAt = (args.at ?? new Date()).toISOString();
  const envelope = buildModelVersionArchiveEnvelope({
    kind: args.kind,
    modelVersion: version,
    updatedAt,
    payload: args.payload,
    sliceKey: args.sliceKey,
    existing,
    migratedFrom: args.migratedFrom,
  });
  writeFileSync(outPath, `${JSON.stringify(envelope, null, 2)}\n`, "utf8");
  const flatPath = resolveFlatModelVersionMetricsPath({
    rootDir: args.rootDir,
    modelVersion: version,
    cwd,
  });
  if (flatPath !== outPath && existsSync(flatPath)) {
    unlinkSync(flatPath);
  }
  return outPath;
}

/** Move flat `/<modelVersion>.json` files into `<M-D-YYYY>/<modelVersion>.json`. */
export function reorganizeFlatModelVersionArchives(args: {
  rootDir: string;
  cwd?: string;
  dryRun?: boolean;
}): number {
  const cwd = args.cwd ?? process.cwd();
  const base = join(cwd, args.rootDir);
  if (!existsSync(base)) return 0;
  let moved = 0;
  for (const name of readdirSync(base)) {
    if (!MODEL_VERSION_PATTERN.test(name.replace(/\.json$/i, ""))) continue;
    const modelVersion = name.replace(/\.json$/i, "");
    const flatPath = join(base, name);
    const datedPath = resolveModelVersionMetricsPath({
      rootDir: args.rootDir,
      modelVersion,
      cwd,
    });
    if (flatPath === datedPath) continue;
    if (args.dryRun) {
      moved++;
      continue;
    }
    if (existsSync(datedPath)) {
      const flatEnv = readModelVersionArchiveIfExists(flatPath);
      if (flatEnv) {
        writeModelVersionMetricsArchive({
          rootDir: args.rootDir,
          modelVersion,
          kind: flatEnv.kind,
          payload: flatEnv.latest ?? flatEnv,
          cwd,
        });
      }
      unlinkSync(flatPath);
    } else {
      mkdirSync(dirname(datedPath), { recursive: true });
      renameSync(flatPath, datedPath);
    }
    moved++;
  }
  return moved;
}

/** @deprecated Prefer `writeModelVersionMetricsArchive` with `modelVersion`. */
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

/** @deprecated Prefer `writeModelVersionMetricsArchive`. */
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

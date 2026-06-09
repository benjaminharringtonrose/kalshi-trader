export function requireEnv(key: string): string {
  const val = process.env[key];
  if (!val) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return val;
}

export function optionalEnv(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export function optionalBool(key: string, fallback: boolean): boolean {
  const raw = process.env[key];
  if (!raw) return fallback;
  return raw.toLowerCase() === "true" || raw === "1";
}

export function optionalNum(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (Number.isNaN(parsed)) {
    throw new Error(
      `Environment variable ${key} must be a number, got: ${raw}`,
    );
  }
  return parsed;
}

export function optionalCommaList(key: string, fallback: string[]): string[] {
  const raw = process.env[key];
  if (!raw?.trim()) return fallback;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function normalizeHoursEt(hours: number[]): number[] {
  return [...new Set(hours)]
    .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23)
    .sort((a, b) => a - b);
}

export function optionalPositionSizingMode(
  key: string,
  fallback: "edge" | "trend_spread",
): "edge" | "trend_spread" {
  const raw = process.env[key];
  if (!raw?.trim()) return fallback;
  const s = raw.trim().toLowerCase();
  if (s === "trend_spread" || s === "trend-spread") return "trend_spread";
  return "edge";
}

export function envDefined(key: string): boolean {
  return (
    process.env[key] !== undefined && String(process.env[key]).trim() !== ""
  );
}

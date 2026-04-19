/**
 * Deterministic JSON string for comparing structured payloads (sorted object keys).
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(toStable(value));
}

function toStable(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((x) => toStable(x));
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    out[k] = toStable(obj[k]);
  }
  return out;
}

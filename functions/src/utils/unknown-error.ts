/** Human-readable message for logging (SDK errors are often plain objects). */
export function formatUnknownError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object") {
    const o = err as Record<string, unknown>;
    if (typeof o.message === "string" && o.message.length > 0) return o.message;
    if (typeof o.error === "string" && o.error.length > 0) return o.error;
    if (typeof o.error_description === "string") return o.error_description;
    const nested = o.error;
    if (nested && typeof nested === "object") {
      const e = nested as Record<string, unknown>;
      if (typeof e.message === "string") return e.message;
    }
    const response = o.response;
    if (response && typeof response === "object") {
      const r = response as Record<string, unknown>;
      const data = r.data;
      if (data && typeof data === "object") {
        const d = data as Record<string, unknown>;
        if (typeof d.message === "string") return d.message;
        if (typeof d.error === "string") return d.error;
      }
      if (typeof r.statusText === "string" && typeof r.status === "number") {
        return `${r.status} ${r.statusText}`;
      }
    }
    try {
      return JSON.stringify(err);
    } catch {
      return String(err);
    }
  }
  return String(err);
}

export function isRetryableHttpError(err: unknown): boolean {
  const msg = formatUnknownError(err).toLowerCase();
  if (/429|503|502|504|rate.?limit|too many requests|temporarily unavailable|timeout|econnreset|etimedout/.test(msg)) {
    return true;
  }
  if (err && typeof err === "object") {
    const status =
      (err as { status?: number }).status ??
      (err as { statusCode?: number }).statusCode ??
      (err as { response?: { status?: number } }).response?.status;
    if (status === 429 || status === 503 || status === 502 || status === 504) return true;
  }
  return false;
}

/**
 * Kalshi HTTP errors (e.g. Create Order 400) use ErrorResponse:
 * code, message, details, service — see
 * https://docs.kalshi.com/api-reference/orders/create-order
 *
 * Common client-side 400 causes (price cents, post_only, etc.) are documented in
 * `services/kalshi-order-params.ts`.
 */

function getAxiosLikeResponse(err: unknown): { status?: number; data: unknown } | null {
  if (!err || typeof err !== "object") return null;
  const r = (err as { response?: { status?: number; data?: unknown } }).response;
  if (r === undefined || r === null) return null;
  return { status: r.status, data: r.data };
}

function formatResponseBody(status: number | undefined, data: unknown): string {
  if (data === undefined || data === null) {
    return status != null ? `HTTP ${status}` : "Unknown error";
  }
  if (typeof data === "string") {
    return status != null ? `HTTP ${status}: ${data}` : data;
  }
  if (typeof data !== "object") {
    return status != null ? `HTTP ${status}: ${String(data)}` : String(data);
  }

  const o = data as Record<string, unknown>;

  const code = typeof o.code === "string" ? o.code : undefined;
  const message = typeof o.message === "string" ? o.message : undefined;
  const details = typeof o.details === "string" ? o.details : undefined;
  const service = typeof o.service === "string" ? o.service : undefined;

  if (code || message || details || service) {
    const bits: string[] = [];
    if (status != null) bits.push(`HTTP ${status}`);
    if (code) bits.push(`code=${code}`);
    if (message) bits.push(message);
    if (details) bits.push(`details=${details}`);
    if (service) bits.push(`service=${service}`);
    return bits.join(" | ");
  }

  for (const key of ["error", "reason", "detail"]) {
    if (typeof o[key] === "string") {
      return status != null ? `HTTP ${status}: ${o[key]}` : String(o[key]);
    }
  }

  try {
    return status != null ? `HTTP ${status}: ${JSON.stringify(data)}` : JSON.stringify(data);
  } catch {
    return status != null ? `HTTP ${status}` : "Error (unserializable body)";
  }
}

/** Single string for alerts and human-readable logs. */
export function formatApiError(err: unknown): string {
  const payload = getAxiosLikeResponse(err);
  if (payload) return formatResponseBody(payload.status, payload.data);
  if (err instanceof Error && err.message) return err.message;
  return String(err);
}

/** Structured fields for Cloud Logging / JSON logs (queryable). */
export function apiErrorLogFields(err: unknown): Record<string, unknown> {
  const payload = getAxiosLikeResponse(err);
  if (!payload) return {};
  const out: Record<string, unknown> = {};
  if (payload.status != null) out.httpStatus = payload.status;
  const d = payload.data;
  if (d && typeof d === "object" && !Array.isArray(d)) {
    const o = d as Record<string, unknown>;
    if (typeof o.code === "string") out.kalshiCode = o.code;
    if (typeof o.message === "string") out.kalshiMessage = o.message;
    if (typeof o.details === "string") out.kalshiDetails = o.details;
    if (typeof o.service === "string") out.kalshiService = o.service;
    if (
      out.kalshiCode === undefined &&
      out.kalshiMessage === undefined &&
      out.kalshiDetails === undefined
    ) {
      out.responseBody = JSON.stringify(d);
    }
  } else if (d !== undefined && d !== null) {
    out.responseBody = typeof d === "object" ? JSON.stringify(d) : d;
  }
  return out;
}

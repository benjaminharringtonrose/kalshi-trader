/**
 * Kalshi Create Order — common validation and 400 pitfalls
 * (see https://docs.kalshi.com/api-reference/orders/create-order)
 *
 * - **Price cents:** `yes_price` / `no_price` must be integers in **1–99** (contract price in cents),
 *   not dollar floats (e.g. use `50` for $0.50, not `0.5`).
 * - **post_only:** If true, an order that would cross the spread and take immediately → 400.
 * - **client_order_id:** Reusing an id → usually **409**; can surface as a malformed **400**.
 * - **side:** Only `"yes"` or `"no"`.
 * - **Order shape:** The TS `CreateOrderRequest` uses limit fields + `time_in_force`; there is no
 *   separate `type` field on the request — IOC/FoK/GTC express execution style.
 */

/** Convert a dollar price (0–1 for typical contracts) to integer cents for the API. */
export function priceDollarsToKalshiCents(priceDollars: number): number {
  return Math.round(priceDollars * 100);
}

/** @returns error message if invalid, else null */
export function kalshiSidePriceCentsError(
  cents: number,
  field: "yes_price" | "no_price",
): string | null {
  if (!Number.isFinite(cents)) return `${field}: non-finite cents (${cents})`;
  if (!Number.isInteger(cents)) return `${field}: must be whole cents (Kalshi API), got ${cents}`;
  if (cents < 1 || cents > 99) {
    return `${field}: Kalshi requires 1–99 cents, got ${cents} (check implied price / rounding)`;
  }
  return null;
}

/** Parse dollar fields from Kalshi order API responses; missing or invalid → 0 (avoids NaN in Firestore). */
export function parseKalshiOrderDollars(raw: unknown): number {
  const n = parseFloat(String(raw ?? ""));
  return Number.isFinite(n) ? n : 0;
}

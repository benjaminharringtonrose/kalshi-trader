/**
 * Compatibility helpers for reading Kalshi Fill direction fields.
 *
 * Kalshi v3.19+ adds `outcome_side` (yes|no) and `book_side` (bid|ask). Both
 * encode the same directional-exposure bit (long-yes vs long-no) and neither
 * recovers the legacy `action` (buy|sell) on its own:
 *
 *   | action | side | outcome_side | book_side |
 *   |--------|------|--------------|-----------|
 *   | buy    | yes  | yes          | bid       |
 *   | sell   | no   | yes          | bid       |
 *   | buy    | no   | no           | ask       |
 *   | sell   | yes  | no           | ask       |
 *
 * So `book_side=bid` covers both buy-yes AND sell-no, and `book_side=ask`
 * covers both buy-no AND sell-yes. For correct cash-flow accounting we MUST
 * keep reading the legacy `action` field, which Kalshi has committed to
 * returning until at least May 28, 2026.
 *
 * We prefer the legacy `side`/`action` fields whenever they are present and
 * only fall back to the new fields when legacy is missing.
 */

import type { Fill } from "kalshi-typescript";

type FillLike = Fill & {
  outcome_side?: string;
  book_side?: string;
};

/** Which leg of the contract (yes/no) the fill transacted on. */
export function fillOutcomeSide(fill: Fill): "yes" | "no" {
  if (fill.side === "yes" || fill.side === "no") return fill.side;
  // Legacy `side` missing — best-effort fallback. Note that `book_side` is a
  // directional-exposure bit, not the traded leg: for a sell-no fill we will
  // return "yes" here even though the actual price leg was NO. Without the
  // legacy field there is no way to recover which leg was traded.
  const f = fill as FillLike;
  if (f.book_side === "bid") return "yes";
  if (f.book_side === "ask") return "no";
  if (f.outcome_side === "yes" || f.outcome_side === "no") return f.outcome_side;
  throw new Error(
    `Fill ${fill.fill_id ?? "?"} missing both legacy 'side' and new direction fields`,
  );
}

/** Whether the fill was a buy (opening risk) or a sell (closing risk). */
export function fillIsBuy(fill: Fill): boolean {
  if (fill.action === "buy") return true;
  if (fill.action === "sell") return false;
  // Kalshi's new fields cannot encode buy vs sell on a single fill (bid
  // covers both buy-yes and sell-no; ask covers buy-no and sell-yes). When
  // legacy `action` is dropped, callers will need to correlate fills with
  // their originating order's action to determine direction.
  throw new Error(
    `Fill ${fill.fill_id ?? "?"} is missing legacy 'action' and the new Kalshi API has no per-fill replacement`,
  );
}

export function fillIsSell(fill: Fill): boolean {
  return !fillIsBuy(fill);
}

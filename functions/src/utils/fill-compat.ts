/**
 * Forward-compatible helpers for reading Kalshi Fill fields.
 *
 * The installed kalshi-typescript SDK (v3.12) only types `side` and `action`.
 * The live API (v3.19+) has deprecated those in favor of `outcome_side` and
 * `book_side`. These helpers read the new fields first and fall back to the
 * legacy fields so the code works regardless of which API version responds.
 */

import type { Fill } from "kalshi-typescript";

type FillLike = Fill & {
  outcome_side?: string;
  book_side?: string;
};

export function fillOutcomeSide(fill: Fill): "yes" | "no" {
  const f = fill as FillLike;
  if (f.outcome_side === "yes" || f.outcome_side === "no") {
    return f.outcome_side;
  }
  return fill.side as "yes" | "no";
}

export function fillIsBuy(fill: Fill): boolean {
  const f = fill as FillLike;
  if (f.book_side === "bid") return true;
  if (f.book_side === "ask") return false;
  return fill.action === "buy";
}

export function fillIsSell(fill: Fill): boolean {
  return !fillIsBuy(fill);
}

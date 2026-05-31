# AI model: trade outcome, strike context, and what “win” means

This document explains how the GRU model relates to **spot vs strike** and to **market settlement**. It complements the pipeline overview in [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md).

## What the model is trained to predict

The training label is **binary profitability at settlement**, not a direct “will spot finish above/below the strike?” classifier.

From settled trades, each sequence step uses the feature vector for that trade; the label for the **last** timestep is:

- **1 (“win”)** if `pnl > 0` after Kalshi settlement
- **0 (“loss”)** if `pnl ≤ 0`

Trades with very small |P&L| can be dropped when `labelDeadzonePnl` is configured (see `buildSequenceDataset` in `functions/src/ml/gru-features.ts`).

So the model learns **P(trade ends profitable) | recent history + current inputs**, where “profitable” is **payout minus cost** on the stored position, consistent with `computeTradeSettlementPnl` in `functions/src/services/settlement-pnl-strategy.ts` (`payout - trade.totalCost` using the market result `yes` / `no`).

### Why this is related to—but not the same as—strike

For a simple **YES-only** position on a market whose YES outcome means “spot is above the strike” (typical “above $X” crypto contracts), a YES win at settlement usually implies spot finished on the YES side of the rule. A **NO** position wins when the market resolves NO.

However, the **training target is always dollar P&L**, which also depends on:

- entry price and fees,
- contract sizing,
- mixed YES/NO legs if present,
- any market-specific resolution wording (the bot stores result + economics; it does not train a separate “physical spot” head).

So you should **not** interpret `aiPredWinProb` as a calibrated “probability spot ends above strike.” It is a **trade-outcome** score learned from historical P&L, with strike distance supplied only as **input features** (below).

## How spot vs strike enters the model

At signal time the directional strategy can attach **`entrySpotVsStrikePct`**: raw percentage distance of spot from strike, matching the dashboard notion “% from strike”:

\[
\text{raw} = \frac{\text{spot} - \text{strike}}{\text{strike}} \times 100
\]

(see `Signal.entrySpotVsStrikePct` in `functions/src/types/trading.ts` and population from `ev-directional` via `entryFeatures?.spotVsStrikePct`.)

That raw value is turned into a **directionally aligned** scalar before it becomes model input:

```289:295:functions/src/ml/gru-features.ts
function directionalSpotVsStrikePct(
  raw: number | undefined,
  isYesSide: number,
): number {
  if (!Number.isFinite(raw)) return 0;
  return isYesSide ? (raw as number) : -(raw as number);
}
```

**Interpretation:**

- **YES side:** feature = raw % from strike. Positive ⇒ spot is above strike (for the usual “above” contract definition).
- **NO side:** feature = negated raw. Positive ⇒ spot is **below** strike (the direction that tends to favor NO on an “above” contract).

The feature name in the vector is still `directionalSpotVsStrikePct` (see `AI_FEATURE_NAMES` in `functions/src/ml/gru-features.ts`). If `entrySpotVsStrikePct` is missing, this input is **0**.

### Optional: `targetMoveZ`

When the **`targetmovez`** feature group is enabled (it is **off** in the default disabled-groups string `strategy,time,topup,targetmovez`), the model also gets **`targetMoveZ`**: directional distance scaled by a time- and volatility-based expected move, clamped to roughly [-10, 10].

When **`spotentry`** is enabled (default — not in the disabled-groups list), the model also gets **`entryRsi`**, **`entrySpotMomentumPct`**, and **`nearStrikeFlag`** from persisted entry context (see [AI_FALSE_POSITIVE_ANALYSIS.md](./AI_FALSE_POSITIVE_ANALYSIS.md)).

## Inference: from sequence to “win” / “loss”

Live prediction (`predictTradeOutcome` in `functions/src/ml/gru-inference.ts`):

1. Build a length-`sequenceLength` tensor: the **last N−1** trades’ feature rows (normalized) plus the **current candidate signal** as the final step.
2. Run the recurrent model; read the **win head** (sigmoid) as `pRaw ∈ [0,1]`.
3. Apply **temperature scaling** from training metadata.
4. Expose:
   - `aiPredWinProb` = calibrated `p`
   - `aiPredLabel` = `"win"` if `p >= confidenceThreshold`, else `"loss"`

Two-head models still only use the win head for the executor gate today; see comments in `gru-inference.ts`.

The executor may **require** `aiPredLabel === "win"` when AI gating is on and the probability falls inside the configured band; see [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md#trade-gating-logic).

## Practical summary

| Question | Answer |
| -------- | ------ |
| Does the model directly predict “price above/below strike”? | **No.** It predicts **profitable settlement** (P&L sign) from history + features. |
| Where does strike appear? | As **`directionalSpotVsStrikePct`** (and optionally **`targetMoveZ`**, **`nearStrikeFlag`**) derived from **`entrySpotVsStrikePct`** and side. |
| What does a high `aiPredWinProb` mean? | **Higher model belief that a trade like this (with this context) would have been profitable** in the training distribution, not a guarantee about spot at expiry. |

For architecture, training objectives, and gating, use [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md).

---
name: remove-feature
description: >-
  A/B test removing one GRU feature: baseline backtest, disable the named feature,
  train 1 iteration with --save, backtest again; re-promote baseline if removal hurt.
  Use when the user invokes /remove-feature or asks to test dropping a single AI feature
  (e.g. isMarketOther).
---

# Remove feature

One-feature removal experiment: **baseline backtest → disable feature → train → backtest → re-promote if worse**.

## Input

User supplies **one** feature name (e.g. `/remove-feature isMarketOther`).

1. Confirm it exists in `AI_FEATURE_NAMES` (`functions/src/ml/gru-features.ts`).
2. If already off under repo defaults (`strategy,topup` + `edgePct`), say so and stop.

## Env (removal run)

Keep repo default **groups**; append the feature to default **disabled features**:

```bash
export AI_MODEL_DISABLE_FEATURE_GROUPS=strategy,topup
export AI_MODEL_DISABLE_FEATURES=edgePct,<FEATURE>
```

Replace `<FEATURE>` with the user’s name. Example: `edgePct,isMarketOther`.

**Train and backtest must use the same env** so the artifact and eval match.

## Steps (run in order)

All from `functions/`.

### 1. Baseline backtest

Repo default toggles only (do **not** export removal env yet):

```bash
npm run backtest
```

Record **baseline `modelVersion`** (needed for step 4), TP/FP, recall, AUC, trust P&L (note threshold — default **0.78**; use `--threshold=0.68` if comparing to [AI_GRU_RUN_LOG.md](../../docs/AI_GRU_RUN_LOG.md)).

### 2. Train without the feature

```bash
export AI_MODEL_DISABLE_FEATURE_GROUPS=strategy,topup
export AI_MODEL_DISABLE_FEATURES=edgePct,<FEATURE>
npm run train:gru -- --i=1 --save
```

Requires Firebase credentials and enough settled trades. `--save` promotes the new model to **latest** (required for step 3).

### 3. Backtest after removal

Same env as step 2:

```bash
npm run backtest
```

### 4. Re-promote baseline if removal hurt

Step 2’s `--save` replaces **latest** with the removal model. If removal **hurt** at the threshold used — **FP went up** and/or **TP−FP went down** — restore the pre-experiment model:

```bash
npm run build && node lib/scripts/promote-gru-model-version.js <baselineModelVersion>
```

Use the `modelVersion` from step 1. Skip this step if removal helped or was neutral on both FP and TP−FP.

## Report

Short comparison table:

| | Baseline | Feature removed |
|--|----------|-----------------|
| modelVersion | … | … |
| TP / FP @ threshold | … | … |
| recall | … | … |
| AUC | … | … |

State whether removal helped or hurt on **FP** and **TP−FP** at the threshold used. If hurt, note that step 4 re-promoted the baseline model.

## Rules

- Do **not** edit `gru-features.ts` defaults — env-only for this test.
- Do **not** commit unless asked.
- Baseline uses the **old** latest model; after `--save`, backtest loads the **new** model automatically.
- Fair eval: feature toggles at backtest must match how that model was trained.
- After a hurtful removal, always re-promote the baseline — do not leave a worse model as **latest**.

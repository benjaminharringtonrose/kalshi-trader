---
name: train
description: User supplies an LSTM baseline (metrics paste); agent analyzes it, rewrites the 10 env bundles in functions/scripts/run-lstm-tuning-iterations.sh, runs the sweep (npm run train:lstm:tune), picks best by valAuc/valLoss vs training JSONL, applies functions/src/config/index.ts defaults, persists with train:lstm -- --save only if an iteration wins. Use for /train.
---

# Train

Use this skill to run repeatable LSTM metric tuning in `functions/`.

## Goal

Improve validation quality from the **training** pipeline (primary: `averages.valAuc`, secondary: `averages.valLoss`) using **10 env-var experiments** defined in `functions/scripts/run-lstm-tuning-iterations.sh`. After all runs complete, align repo defaults in `functions/src/config/index.ts` with the winner and persist only when an iteration beats the comparison baseline (see below).

## Baseline (user-supplied — required)

The user **always** provides a baseline; **do not** start by running `npm run train:lstm` for baseline unless they explicitly ask for a fresh baseline run.

**Acceptable baseline inputs**

1. **Preferred:** The JSON object (or paste) from the line after **`LSTM training complete`** — use `averages.valAuc`, `averages.valLoss`, and optionally `averages.valBrier`, `averages.valPrAucLoss`, plus per-run detail if present.
2. **Also allowed:** A short metrics table (accuracy, precision, recall, confusion matrix, AUC, Brier, etc.) from **backtest / holdout / analytics** — useful for **hypotheses** (e.g. FP-heavy → focal/class weight; low recall → threshold training or class balance).

**Apples-to-oranges caveat**

- JSONL lines from the tuning script are **`valAuc` / `valLoss` from the same `train:lstm` summary** (training validation split).
- A user baseline from **backtest** may use a different dataset or metric definition. **Do not** pretend `valAuc` from JSONL must numerically beat a backtest `auc` without re-running the same eval.
- In the report: state baseline **source** (training summary vs backtest paste) and compare iteration winners **to each other** on JSONL; use the user baseline to **justify** which knobs the 10 iterations probe.

## Agent workflow (order matters)

1. **Ingest baseline**  
   Extract whatever numeric fields exist. Note class balance / confusion hints (FP, FN, precision, recall) if pasted.

2. **Analyze and hypothesize**  
   From the baseline, derive **concrete hypotheses** (examples, not exhaustive):
   - Low recall / many FN → class weight, focal `AI_MODEL_FOCAL_*`, `AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER`, `AI_MODEL_AUTO_CLASS_WEIGHT`.
   - High loss or unstable fit → `AI_MODEL_LEARNING_RATE`, `AI_MODEL_BATCH_SIZE`, `AI_MODEL_DROPOUT_RATE`.
   - Capacity vs generalization → `AI_MODEL_SEQUENCE_LENGTH`, `AI_MODEL_LSTM_UNITS`, `AI_MODEL_DENSE_UNITS`, `AI_MODEL_DENSE_UNITS_2`.
   - Calibration / Brier → `AI_MODEL_CALIBRATION_ENABLED`, training regularity.
   - Speed / iteration cost → keep bundles focused; tuning script uses **`--iterations=1`** per bundle (single train pass per experiment).

3. **Edit `functions/scripts/run-lstm-tuning-iterations.sh`**  
   - Replace the **10** `export ITER_ENV_DESC=...` + `run_iter N ...` blocks with bundles that **directly test** those hypotheses.
   - Keep **exactly 10** iterations (`run_iter 1` … `run_iter 10`).
   - Each `ITER_ENV_DESC` must **human-readably match** the env vars passed to `run_iter` on the next line.
   - Prefer **one clear knob cluster per iteration** when possible; **small multi-knob bundles** are allowed when coordinated (e.g. LR + batch size).

4. **Run the sweep**  
   From `functions/`:
   - `npm run train:lstm:tune`  
   - or `bash scripts/run-lstm-tuning-iterations.sh [path/to/out.jsonl]`  
   Default output: `functions/.lstm-tuning-results.jsonl` (gitignored). If the run aborts, report partial JSONL and suggest faster host or fewer epochs via env in bundles.

5. **Select winner (training metrics)**  
   - Load **user baseline** (for narrative) + every JSONL line (`id`, `valAuc`, `valLoss`, …).
   - Among **baseline + Iter1..Iter10**: pick **highest `valAuc`**, tie-break **lower `valLoss`**.
   - If the user baseline **lacks** `valLoss` (e.g. backtest-only paste), compare **`valAuc` only** against the user’s primary scalar (e.g. `auc`), and state the limitation.
   - Ignore `valPrAucLoss` for **this** ordering (that ordering is for `pickBestRun` *within* each `train:lstm` invocation).

6. **Apply + verify**  
   - Map the winning row’s `env` to defaults in `functions/src/config/index.ts` (`optionalNum` / `optionalBool` second argument for overridden knobs only). Revert experimental edits not part of the winner.
   - `cd functions && ./node_modules/.bin/tsc --noEmit -p tsconfig.json`

7. **Persist**  
   - If best is **baseline** (user metrics only — no winning iter): **no** `train:lstm -- --save` unless user asks.
   - If best is **IterX** with better training metrics than the comparison rule: one final `cd functions && npm run train:lstm -- --save` (credentials required).

## Execution rules

1. **Scope** — Work only in `functions/` unless shared types require it. Do not change inference/trading execution in this workflow.
2. **Script is the experiment plan** — The agent **must** update `run-lstm-tuning-iterations.sh` from baseline analysis **before** running the sweep (not only run the stock bundles).
3. **Exactly 10 iterations** — Do not add/remove iteration count.
4. **Document bundles** — Final report lists every `Iter1..Iter10` env string and why it was chosen from the baseline.
5. **Metric selection** — Primary `valAuc`, tie-break `valLoss`; do not use `valAccuracy` as primary under imbalance.

## Recommended knob clusters (for designing the 10 bundles)

1. Optimization: `AI_MODEL_LEARNING_RATE`, `AI_MODEL_EPOCHS`, `AI_MODEL_BATCH_SIZE`
2. Capacity: `AI_MODEL_SEQUENCE_LENGTH`, `AI_MODEL_LSTM_UNITS`, `AI_MODEL_DENSE_UNITS`, `AI_MODEL_DROPOUT_RATE`
3. Class / loss shape: `AI_MODEL_AUTO_CLASS_WEIGHT`, `AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER`, `AI_MODEL_FOCAL_GAMMA`, `AI_MODEL_FOCAL_ALPHA`

## Safe workflow template

1. User pastes baseline → agent analyzes → **edit** `functions/scripts/run-lstm-tuning-iterations.sh`.
2. Run `cd functions && npm run train:lstm:tune`.
3. Compare JSONL + baseline; pick winner; apply `functions/src/config/index.ts`.
4. `train:lstm -- --save` only if IterX wins per rules above.
5. `tsc --noEmit` in `functions/`.
6. Return summary (include path to JSONL).

## Output format

```markdown
Baseline (user): source=training|backtest|mixed, valAuc=..., valLoss=..., notes=...
Hypothesis: ...
Script edits: Iter1..Iter10 (one line each env bundle)
Iter1: valAuc=..., valLoss=...
...
Iter10: valAuc=..., valLoss=...
Best: Baseline|IterX (valAuc=..., valLoss=...)
Attempts: 10
Decision: kept_as_best|reverted_to_best
PersistedSave: saved_new_best|no_save_needed
Files: ...
```

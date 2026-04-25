---
name: train
description: Run iterative LSTM tuning via `npm run train:lstm:tune` (10 preset env bundles → `functions/.lstm-tuning-results.jsonl`) or manual `train:lstm` iterations, pick the best by valAuc then valLoss (baseline vs Iter1..10), apply defaults in `functions/src/config/index.ts`, and persist with `train:lstm -- --save` only when an iteration beats baseline. Use for /train or automated LSTM metric tuning.
---

# Train

Use this skill to run repeatable LSTM metric tuning in `functions/`.

## Goal

Improve validation quality (primary: `valAuc`, secondary: `valLoss`) by running all 10 tuning iterations. After all runs complete, set the repo/config back to the best performer among baseline + iterations.

This skill may adjust a small bundle of related configs in the same iteration (for example, LR + batch size + epochs) when that is more effective than isolated changes.

## Execution Rules

1. **Scope**
   - Work only in `functions/` unless a shared type/config file requires edits.
   - Do not change inference/trading decision logic in this workflow.
2. **Baseline First**
   - Prefer running baseline once with current code in metrics-only mode (no model upload):
     - `cd functions && npm run train:lstm`
   - Record baseline metrics from the final JSON block (`averages.valAuc`, `averages.valLoss`).
   - If the user pastes a recent `averages` block (for example from a prior run), you may treat that as the **recorded baseline** and skip re-running baseline to save wall-clock time. State clearly in the report that selection used a user-supplied baseline.
   - After baseline, form an **educated hypothesis** (what likely improves AUC / calibration) before running the 10-iteration sweep.
3. **Exactly 10 Iterations (two supported modes)**
   - **Mode A — Scripted sweep (preferred):** From `functions/`, run:
     - `npm run train:lstm:tune`  
       or `bash scripts/run-lstm-tuning-iterations.sh [path/to/out.jsonl]`  
     This runs **10 fixed env-var bundles** in sequence (LR, epochs, batch size, sequence/units/dense, dropout, class weight, focal+LR). Default output is `functions/.lstm-tuning-results.jsonl` (gitignored). Each line is one JSON object: `id`, `env`, `valAuc`, `valLoss`, `valBrier`, `valPrAucLoss`, parsed from the log line after `LSTM training complete`.
     - You are expected to **edit the env bundles in `functions/scripts/run-lstm-tuning-iterations.sh` after baseline** when warranted by results (for example changing variable names/values to test a stronger hypothesis).
     - Keep exactly **10** scripted iterations; do not add/remove iteration count in this workflow.
     - Document every edited bundle (`Iter1..Iter10`) in the final report.
     - Expect roughly **3–4 minutes per iteration** on a typical laptop (~35–45 minutes total). If the host kills long jobs, run the script locally or run iterations in smaller batches and merge JSONL lines manually.
   - **Winner selection (scripted or manual):** Load baseline `valAuc` / `valLoss` plus every JSONL line (or your manual log). Pick the candidate with **highest `valAuc`**, tie-break **lower `valLoss`**, over **baseline + Iter1..Iter10**. Ignore `valPrAucLoss` for this step (that ordering is only for `pickBestRun` *within* each `train:lstm` invocation).
   - **Apply best to repo:** Map the winning row’s `env` string to defaults in `functions/src/config/index.ts` (`optionalNum` / `optionalBool` second argument only for knobs that were overridden). Revert any experimental edits that are not part of the winner. Then run `tsc --noEmit -p tsconfig.json` in `functions/`.
   - **Mode B — Manual:** Perform 10 sequential `npm run train:lstm` runs with your own env overrides; document knobs per iteration. Same selection and apply rules as Mode A.
   - Only persist code changes that match the selected winner.
4. **Metric Selection**
   - Primary winner: highest `valAuc`.
   - Tie-breaker: lower `valLoss`.
   - Ignore `valAccuracy` as a primary selector when class imbalance is present.
5. **Revert/Apply Best Requirement**
   - After baseline + 10 iterations, select the best result by metric rules.
   - Revert/apply code/config so the repo reflects that best result (baseline or a specific iteration).
   - Revert/apply only files changed by this tuning session.
6. **Reporting**
   - Provide:
     - Baseline metrics
     - Metrics for all attempted iterations (`Iter1..Iter10`)
     - Knob changes per iteration (including multi-knob bundles)
     - Best source (`Baseline` or `IterX`)
     - Final decision: `reverted_to_best` or `kept_as_best`
      - Whether a persisted save was performed: `saved_new_best` or `no_save_needed`
     - Exact files kept (if any)
7. **Persist Only on New Best**
   - After selecting best by metrics and reverting/applying files:
     - If best is `Baseline`, **do not** run a persistence training pass.
     - If best is `IterX` (a new configuration/architecture/strategy), run one final persisted pass:
       - `cd functions && npm run train:lstm -- --save`
   - This final persisted pass is the only step that should upload model artifacts.
8. **Proactive Ideas and Logic**
   - If metrics stagnate, propose at least 1-3 concrete ideas before later iterations.
   - Do not hesitate to introduce new training-side logic when justified (for example: regularization adjustments, callback strategy changes, or dataset split strategy tweaks).
   - Keep proposals scoped to model training/evaluation; do not change trading execution behavior in this workflow.

## Recommended Knob Order

Prefer changing one cluster per iteration so results are attributable, but use bundled multi-knob changes when a coordinated move is likely better:

1. **Optimization knobs**
   - `AI_MODEL_LEARNING_RATE`
   - `AI_MODEL_EPOCHS`
   - `AI_MODEL_BATCH_SIZE`
2. **Sequence/model capacity**
   - `AI_MODEL_SEQUENCE_LENGTH`
   - `AI_MODEL_LSTM_UNITS`
   - `AI_MODEL_DENSE_UNITS`
   - `AI_MODEL_DROPOUT_RATE`
3. **Class handling**
   - `AI_MODEL_AUTO_CLASS_WEIGHT`
4. **Coordinated bundles (allowed)**
   - Learning dynamics bundle: `AI_MODEL_LEARNING_RATE` + `AI_MODEL_BATCH_SIZE` + `AI_MODEL_EPOCHS`
   - Capacity bundle: `AI_MODEL_SEQUENCE_LENGTH` + `AI_MODEL_LSTM_UNITS` + `AI_MODEL_DENSE_UNITS`
   - Generalization bundle: `AI_MODEL_DROPOUT_RATE` + class-weight strategy

## Safe Workflow Template

1. Capture baseline (run `npm run train:lstm` or accept user-supplied `averages`).
2. Track touched files from this session (typically only `functions/src/config/index.ts` when applying defaults).
3. Run **Mode A**: `cd functions && npm run train:lstm:tune` **or** Mode B manual iterations.
4. Compare baseline + JSONL lines (or manual table); select best by `valAuc`, tie-break `valLoss`.
5. Revert/apply `functions/src/config/index.ts` defaults to match the winner; discard losing experiments.
6. Persist once with `cd functions && npm run train:lstm -- --save` only if the winner is **Iter1..Iter10** (not baseline). Requires working Firebase/Storage credentials; if this step fails, still report the winning config and note that artifacts were not uploaded.
7. Re-run `tsc --noEmit -p tsconfig.json` in `functions/`.
8. Return concise summary with numeric evidence (include path to JSONL if used).

## Output Format

Use this compact structure:

```markdown
Baseline: AUC=..., Loss=...
Iter1: AUC=..., Loss=...
...
Iter10: AUC=..., Loss=...
Best: Baseline|IterX (AUC=..., Loss=...)
Attempts: 10
Decision: kept_as_best|reverted_to_best
PersistedSave: saved_new_best|no_save_needed
Files: ...
```


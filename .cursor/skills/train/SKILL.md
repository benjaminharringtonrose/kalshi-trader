---
name: train
description: Run iterative LSTM tuning for this repo by executing npm run train:lstm across 10 tuning iterations in metrics-only mode (default), then revert/apply to the single best-performing configuration and persist only if that best candidate is new via -- --save. This skill can tune multiple config knobs at once when it improves search efficiency, and it should proactively suggest new training logic or ideas when results plateau. Use when the user invokes /train or asks to improve model training metrics automatically.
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
   - Run baseline once with current code in metrics-only mode (no model upload):
     - `cd functions && npm run train:lstm`
   - Record baseline metrics from the final JSON block.
3. **Exactly 10 Iterations**
   - Perform 10 sequential tuning attempts every time (no early stop).
   - Each iteration must run:
     - `cd functions && npm run train:lstm`
   - Use env-var overrides for quick experiments when possible.
   - It is acceptable to change multiple related knobs in one iteration; document exactly which knobs changed.
   - Only persist code changes that are promising.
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

1. Capture baseline run metrics with default `npm run train:lstm` (metrics-only).
2. Track touched files from this session.
3. Run iteration 1 in metrics-only mode; log metrics.
4. Run iterations 2..10 in metrics-only mode; log metrics for each.
5. Compare all candidates (baseline + iterations) and select best by `valAuc`, tie-break `valLoss`.
6. Revert/apply touched files to match the selected best candidate.
7. Persist once with `npm run train:lstm -- --save` only if selected best is new (`IterX`), otherwise skip save.
8. Re-run `tsc --noEmit -p tsconfig.json` in `functions/`.
9. Return concise summary with numeric evidence.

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


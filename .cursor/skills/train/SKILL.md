---
name: train
description: Run iterative LSTM tuning for this repo by executing npm run train:lstm, testing up to 10 tuning iterations, and stopping early only when validation metrics improve over baseline. Use when the user invokes /train or asks to improve model training metrics automatically with rollback on no improvement.
---

# Train

Use this skill to run repeatable LSTM metric tuning in `functions/`.

## Goal

Improve validation quality (primary: `valAuc`, secondary: `valLoss`) using up to 10 tuning iterations. Stop early only once at least one iteration beats baseline on `valAuc`. If none beat baseline after 10 attempts, revert code changes made during tuning.

## Execution Rules

1. **Scope**
   - Work only in `functions/` unless a shared type/config file requires edits.
   - Do not change inference/trading decision logic in this workflow.
2. **Baseline First**
   - Run baseline once with current code:
     - `cd functions && npm run train:lstm`
   - Record baseline metrics from the final JSON block.
3. **Up to 10 Iterations (Stop on Improvement)**
   - Perform sequential tuning attempts until one iteration beats baseline on `valAuc` or 10 attempts have been run.
   - Each iteration must run:
     - `cd functions && npm run train:lstm`
   - Use env-var overrides for quick experiments when possible.
   - Only persist code changes that are promising.
4. **Metric Selection**
   - Primary winner: highest `valAuc`.
   - Tie-breaker: lower `valLoss`.
   - Ignore `valAccuracy` as a primary selector when class imbalance is present.
5. **Rollback Requirement**
   - If best iteration does not beat baseline on primary metric (`valAuc`), revert all tuning edits made in this run.
   - Revert only files changed by this tuning session.
6. **Reporting**
   - Provide:
     - Baseline metrics
     - Metrics for every attempted iteration (`Iter1..IterN`, where `N <= 10`)
     - Best iteration
     - Final decision: `kept` or `reverted`
     - Exact files kept (if any)

## Recommended Knob Order

Change one cluster per iteration so results are attributable:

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

## Safe Workflow Template

1. Capture baseline run metrics.
2. Track touched files from this session.
3. Run iteration 1; log metrics.
4. Continue iterations (2..10), stopping early only when an iteration beats baseline `valAuc`.
5. Compare best attempted iteration vs baseline.
6. Keep best-performing changes only if improved; otherwise revert touched files.
7. Re-run `tsc --noEmit -p tsconfig.json` in `functions/`.
8. Return concise summary with numeric evidence.

## Output Format

Use this compact structure:

```markdown
Baseline: AUC=..., Loss=...
Iter1: AUC=..., Loss=...
...
IterN: AUC=..., Loss=... (N <= 10)
Best: IterX (AUC=..., Loss=...)
Attempts: N
Decision: kept|reverted
Files: ...
```


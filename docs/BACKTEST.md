# GRU backtesting

This document describes **offline backtesting** for the persisted GRU: how data is built, how predictions are scored, and how that differs from **live** inference.

## Purpose

Backtest answers: *“If we had applied this saved model and decision threshold to historical settled trades, how would binary win/loss predictions line up with actual P&L?”* It is **not** a full P&L simulator (no fees, sizing, or path-dependent execution).

## Entry point

From `functions/`:

```bash
npm run backtest -- [flags]
```

Implementation: `functions/src/scripts/backtest-gru.ts`  
Core logic: `functions/src/gru/evaluation/backtest.ts`

## Prerequisites

1. **Firebase Admin** — same as other scripts (`GOOGLE_APPLICATION_CREDENTIALS` or `functions/service-account.json` via `ensureAdminApp()`).
2. **Persisted model** — `loadLatestGruInferenceModel()` reads the **latest** training artifact from Firestore (`aiModelStatus.latest` + storage). If nothing is persisted, the script exits with an error.
3. **Settled trades** — `loadTrades()` loads trade documents from Firestore. Rows must be **settled** with non-null `pnl`.

Synthetic rows used during **training** (`src/gru/datasets/synthetic-settled.jsonl`, etc.) are **not** part of this default backtest path; the script evaluates **stored** trades only.

## Training parity vs live inference

Backtest builds **sequences the same way as training**:

- Trades are sorted by `createdAt`.
- Trades with `|pnl| < labelDeadzonePnl` are dropped (same deadzone as training).
- Each timestep in a sequence is **`buildTradeFeatureVector(trade)`** — not the live signal path.
- Vectors are normalized with the **saved** `normalization` from the model artifact (same scaling as training and as batch inference on trades).

**Live trading** (`predictTradeOutcome` / executor) uses **`buildSignalFeatureVector`** on the **final** step for the current signal. Numbers can differ slightly from backtest trade-vectors; the backtest file header calls this out on purpose.

Fair comparison: keep **`AI_MODEL_*`** and **`AI_MODEL_DISABLE_FEATURE_GROUPS`** aligned with how the model was **trained** (see `ensureBacktestFeatureEnv()`).

## Labels and predictions

| Concept | Definition |
| --------|------------ |
| **Actual win** | `pnl > 0` (after deadzone filter). |
| **Predicted win** | **Calibrated** probability ≥ `confidenceThreshold` (env default **0.78** from `buildAiModelConfigFromEnv()`; overridable with `--threshold=`, e.g. `0.68` for run-log baselines). |

The model outputs a raw sigmoid; backtest applies **`calibrationTemperature`** from the artifact (`applyTemperatureToProb`), then thresholds **calibrated** `p` for confusion counts and printed metrics.

## Data slice: full history vs OOS

- **Default:** Every valid sequence from the first possible index through the latest trade (“full history”).
- **`--oos`:** Only sequences whose **chronological sequence index** falls in the **validation tail**, using the same fraction as training: `AI_MODEL_VALIDATION_SPLIT`. The cutoff is computed by `validationSplitMinSequenceIndex()` so the OOS slice mirrors the time-ordered val split used in `buildSequenceDataset`.

Use full history for **overall** fit; use **`--oos`** for a **held-out-style** sanity check on more recent sequences.

## CLI flags

| Flag | Meaning |
| -----|--------|
| `--oos` | Restrict to validation-style tail (see above). |
| `--threshold=0.68` | Decision threshold for predicted win (overrides config default). |
| `--limit=500` | Keep only the **last** N sequences after filters (quick runs). |
| `--json-out=PATH` | Optional extra copy of the full JSON report (same payload as the archive). |
| `--help` | Short usage. |

Every completed backtest writes  
`functions/src/gru/reports/backtesting/{M-D-YYYY}/{modelVersion}.json` when the payload includes a model version (US/Eastern date folder). Runs without a version fall back to `backtest-metrics-{H-MM}.json`.  
The archive includes `backtestConfig` (model artifact, training env parity, CLI flags, slice), `restore` (model prefix + env + suggested flags), and full `result` metrics/diagnostics.

## Output (console)

1. **Run summary** — `modelVersion`, `sequenceLength`, `calibrationTemp`, deadzone, row counts, whether OOS, threshold.
2. **Probability diagnostics** — raw vs calibrated distributions, fraction above threshold, agreement raw vs cal at threshold, mean `p` for actual wins vs losses.
3. **Heuristic interpretation** — shallow automated hints (collapsed logits, separation, etc.).
4. **Metrics block** — accuracy, balanced accuracy, precision/recall (win class), specificity, AUC, Brier, `prAucLoss`.
5. **Confusion matrix** — TP / FP / FN / TN with **predicted win = calibrated p ≥ threshold** and **actual win = P&L > 0**.
6. **Total settlement P&L** — sum of each evaluated trade’s `pnl` (actual outcomes in the slice, not a strategy simulation).

## Related automation

- `functions/scripts/run-fp-focus-backtest-pair.sh` — runs **full** then **OOS** backtests at the same threshold (useful for FP-focused experiments).
- Training loop metrics (`npm run train:gru`) report **`averages.valAuc` / `valLoss`** on the **training validation tensor split**, not this Firestore trade backtest. Treat them as **related but not identical** to `npm run backtest` unless you deliberately align data and procedure.

## Further reading

- [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md) — gating and decision threshold semantics.
- [AI_TRADE_OUTCOME_AND_STRIKE.md](./AI_TRADE_OUTCOME_AND_STRIKE.md) — what the model score represents.
- [BACKEND.md](./BACKEND.md) — training, persistence, inference overview.

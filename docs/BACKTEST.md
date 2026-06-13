# GRU backtesting

This document describes **offline backtesting** for the persisted GRU: what data is evaluated, how sequences are built, how predictions are scored, and how that differs from **live** inference and **training** data loading.

## Purpose

Backtest answers: *“If we had applied this saved model and decision threshold to historical settled trades, how would binary win/loss predictions line up with actual P&L?”*

It is **not**:

- A walk-forward simulation of the live bot opening new positions
- A fee/sizing/path-dependent P&L engine
- The same procedure as `npm run train:gru` validation metrics (those use the training tensor split; see [Training vs backtest metrics](#training-vs-backtest-metrics))

## What we backtest on

### Data source

`npm run backtest` loads **all trade documents** from Firestore via `loadTrades()` (`functions/src/services/firestore-service.ts`). There is no separate backtest dataset file.

Eligible rows for sequence building:

| Filter | Rule |
| ------ | ---- |
| Status | `status === "settled"` |
| Outcome | `pnl !== null` |
| Deadzone | `|pnl| >= labelDeadzonePnl` (same as training; default `0`) |
| Order | Sorted by `createdAt` ascending |

**Included:** bot trades (paper and live), Kalshi portfolio imports (`external: true`), and any other settled rows in Firestore.

**Excluded:** synthetic JSONL rows (training-only), open/unsettled trades, and rows inside the deadzone.

### Training data is not the same slice

Training uses `loadSettledTradesForGruTraining()` (`functions/src/gru/datasets/training-data.ts`), which **drops external imports** and optionally merges synthetic JSONL. Backtest does **not** apply those filters unless you change the script.

| Data | Training (`train:gru`) | Backtest (`npm run backtest`) |
| ---- | ---------------------- | ----------------------------- |
| Firestore bot trades | Yes | Yes |
| Paper trades | Yes | Yes |
| Kalshi imports (`external: true`) | No | **Yes** |
| Synthetic JSONL | Optional merge | No |

When comparing train val metrics to backtest numbers, note that backtest may include external rows training never saw.

### Unit of evaluation: sequences

Backtest does not score trades in isolation. It builds **sliding windows** the same way as `buildSequenceDataset`:

1. Take `sequenceLength` consecutive settled trades (default **64** from the saved model).
2. Build features at each timestep with **`buildTradeFeatureVector(trade)`**.
3. Normalize with the **saved** artifact normalization.
4. Run the persisted GRU; the prediction applies to the **last trade in the window**.
5. Label that last trade: **win** if `pnl > 0`, **loss** otherwise.

So each evaluated row answers: *given the prior `sequenceLength - 1` trades plus this one, would the model have called this trade a win?* Ground truth is **known settlement P&L**, not a replay of live entry signals.

Typical run size is on the order of **~3,000–3,500 sequences** (grows as more trades settle). The console prints `sequences evaluated` and `settled (deadzone rows)` for the current DB.

### Model under test

`loadLatestGruInferenceModel()` reads **`bot/aiModel.latest`** from Firestore and downloads weights from GCS (`ai-models/gru/runs/<version>`). You are always backtesting whatever is **currently promoted**, not an arbitrary version (use `npm run backtest:ab` to compare saved versions).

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
| `--sweep` | Grid search thresholds (default 0.50–0.90 step 0.05) and print trust P&L, precision, recall, FP/FN per threshold. Does not write the normal archive unless combined with `--json-out`. |
| `--sweep-min=`, `--sweep-max=`, `--sweep-step=` | Customize sweep grid (with `--sweep`). |
| `--json-out=PATH` | Optional extra copy of the full JSON report (same payload as the archive). |
| `--help` | Short usage. |

**Promotion trio** (full @ 0.68, full @ 0.78, OOS @ 0.68 on the same model): `npm run backtest:promotion` — see [WORKFLOW.md](./WORKFLOW.md#what-npm-run-backtestpromotion-does).

Every completed backtest writes  
`functions/src/gru/reports/backtesting/{M-D-YYYY}/{modelVersion}.json` when the payload includes a model version (US/Eastern date folder). Runs without a version fall back to `backtest-metrics-{H-MM}.json`.  
The archive includes `backtestConfig` (model artifact, training env parity, CLI flags, slice), `restore` (model prefix + env + suggested flags), and full `result` metrics/diagnostics.

After each normal backtest (not `--sweep`), **`npm run backtest` auto-refreshes** three Cursor canvas charts (precision, recall, specificity) under `.cursor/projects/<repo>/canvases/`. Set `GRU_BACKTEST_CANVAS=0` to skip, or `GRU_BACKTEST_CANVAS_DIR` to override the output folder. Manual refresh: `npm run backtest:canvases`.

## Output (console)

1. **Run summary** — `modelVersion`, `sequenceLength`, `calibrationTemp`, deadzone, row counts, whether OOS, threshold.
2. **Probability diagnostics** — raw vs calibrated distributions, fraction above threshold, agreement raw vs cal at threshold, mean `p` for actual wins vs losses.
3. **Heuristic interpretation** — shallow automated hints (collapsed logits, separation, etc.).
4. **Metrics block** — accuracy, balanced accuracy, precision/recall (win class), specificity, AUC, Brier, `prAucLoss`.
5. **Confusion matrix** — TP / FP / FN / TN with **predicted win = calibrated p ≥ threshold** and **actual win = P&L > 0**.
6. **Trust P&L (pred-win @ threshold)** — sum of `pnl` on rows where the model predicted win. This is the primary **model-comparable** P&L number; use it when picking thresholds or comparing versions.
7. **Dataset P&L (all rows)** — sum of `pnl` over every evaluated sequence’s label trade. Same for any model on the same slice; **not** a model score.

## Training vs backtest metrics

| Source | What it measures |
| ------ | ---------------- |
| `npm run train:gru` | Validation tensor split during training (`valAuc`, `valLoss`, `valPrecision`, checkpoint objective on held-out **tensor** rows). |
| `npm run backtest` | Full Firestore settled-trade sequences scored with the **saved** artifact (default: entire history; optional `--oos` tail). |

Treat these as **related but not identical**. Promotion decisions in [AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md) use Firestore backtest TP/FP @ 0.68 (and related slices), not train val alone.

## Related automation

- `functions/scripts/run-fp-focus-backtest-pair.sh` — runs **full** then **OOS** backtests at the same threshold (useful for FP-focused experiments).
- `./scripts/run-gru-promotion-backtests.sh` / `npm run backtest:promotion` — standard three-slice report after promote.

## Further reading

- [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md) — gating and decision threshold semantics.
- [AI_TRADE_OUTCOME_AND_STRIKE.md](./AI_TRADE_OUTCOME_AND_STRIKE.md) — what the model score represents.
- [BACKEND.md](./BACKEND.md) — training, persistence, inference overview.

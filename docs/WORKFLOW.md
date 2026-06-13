# Kalshi trader — GRU & ops workflow

Commands below run from **`functions/`** unless noted. You need Firebase Admin credentials (service account or ADC) and network access to Firestore + Cloud Storage for training, backtest, and promotion.

```bash
cd functions
```

Training env defaults live in `functions/scripts/run-gru-train-and-backtest.sh` (architecture, focal loss, feature toggles, promotion holdout @ 0.68). Most `train:gru:*` wrappers source that file indirectly.

**Experiment log:** record promotions and metrics in [`docs/AI_GRU_RUN_LOG.md`](docs/AI_GRU_RUN_LOG.md).

**Active model (as of last promotion):** `2026-06-07-e423b7e3` (seq=64, 30 features) — backtest with `npm run backtest` after `promote-gru-model-version.js` points `bot/aiModel.latest` at it. See [`docs/AI_GRU_RUN_LOG.md`](docs/AI_GRU_RUN_LOG.md).

---

## Recommended workflows

### 1. Backtest the model currently promoted in Firestore

`npm run backtest` loads **`bot/aiModel.latest`** + weights from GCS (`ai-models/gru/runs/<version>`), then scores **settled Firestore trades** as training-parity sequences (sliding windows of 64 trades; label = P&L on the last trade). Default slice is **full history**; `--oos` limits to the validation tail. See [`docs/BACKTEST.md`](docs/BACKTEST.md) for data filters (includes external imports; excludes synthetic JSONL), metrics, and how this differs from live inference.

```bash
cd functions
npm run backtest                              # threshold = AI_MODEL_CONFIDENCE_THRESHOLD (default 0.78)
npm run backtest -- --threshold=0.68          # promotion / run-log convention
npm run backtest -- --oos --threshold=0.68    # validation tail only
npm run backtest -- --sweep                   # trust P&L vs threshold grid
```

For the standard **three-run promotion report**, use `npm run backtest:promotion` (see below).

### What `npm run backtest:promotion` does

`npm run backtest:promotion` is an alias for `./scripts/run-gru-promotion-backtests.sh`. It **only runs backtests** — it does not train, tune hyperparameters, or change which model is live. It assumes you have already promoted a version (or want metrics on whatever is currently in `bot/aiModel.latest`).

It runs **`npm run backtest` three times in a row** on the **same** persisted model (loaded from Firestore `bot/aiModel.latest` + GCS weights), with the same settled-trade history and feature env as a normal backtest:

| Step | Command                              | Purpose                                                                                                                                                                           |
| ---- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `backtest -- --threshold=0.68`       | **Run-log / checkpoint metric** — matches promotion holdout threshold (`AI_MODEL_PROMOTION_HOLDOUT_THRESHOLD`). Compare TP/FP here across models and in `docs/AI_GRU_RUN_LOG.md`. |
| 2    | `backtest` (no extra flags)          | **Live-style gate** — uses `AI_MODEL_CONFIDENCE_THRESHOLD` from env (default **0.78**). This is closer to what the bot uses for win/loss labeling after calibration.              |
| 3    | `backtest -- --oos --threshold=0.68` | **Out-of-sample tail** — only the last ~25% of sequences (same time split as `AI_MODEL_VALIDATION_SPLIT`), still @ 0.68. Checks whether full-history gains hold on “future” rows. |

Each run prints the usual block: **TP/FP/FN/TN**, precision/recall, AUC, **trust P&L (pred-win @ threshold)**, and dataset P&L (all rows; not comparable across models). Each run also writes an archive under `functions/src/gru/reports/backtesting/` (same as standalone `npm run backtest`).

```bash
cd functions
npm run backtest:promotion
# equivalent: ./scripts/run-gru-promotion-backtests.sh
```

**When to use it:** after `promote-gru-model-version.js`, at the end of `train:gru:seed-bundle`, or any time you want the full promotion slice logged before updating `AI_GRU_RUN_LOG.md`. It does **not** pick a winner among multiple saved runs — use `train:gru:seed-bundle` / `eval-gru-seed-sweep.sh` for that.

### 2. Train + promote a new GRU (production path)

**Do not** promote from a single `npm run train:gru -- --i=3 --save` — checkpoint seed noise is large. Use a **seed bundle** and FP cap.

**Before training (only if spot-at-entry fields are missing):**

New bot trades (paper and live) already get `entryRsi`, `entrySpotMomentumPct`, `entryVolumeTrend`, `entryAtrPct`, and `entryEmaCrossAligned` from the signal at execution time. The trading engine also runs **in-cycle** spot backfill (`AI_SPOT_ENTRY_CYCLE_BACKFILL`, default on) on any trade still missing fields.

You do **not** need to re-run `npm run backfill:spot-entry` for normal operation after a one-time historical backfill. Use it only for bulk catch-up (imports, restored DB) or if `verify:spot-entry` shows recoverable gaps:

```bash
npm run verify:spot-entry      # quick coverage check (optional)
npm run backfill:spot-entry    # only when verify shows recoverable rows > 0
```

**Seed bundle (10 random seeds, eval @ 0.68, FP ≤ 35, auto-promote winner):**

```bash
TRAIN_ITERATIONS=10 npm run train:gru:seed-bundle
```

Optional env on the same command:

| Env                | Default | Meaning                                   |
| ------------------ | ------- | ----------------------------------------- |
| `TRAIN_ITERATIONS` | `10`    | Number of `--random` trains               |
| `THRESHOLD`        | `0.68`  | Backtest threshold for sweep              |
| `MAX_FP`           | `50`    | Max false positives for “eligible” winner |
| `TRAIN_SAVE`       | `1`     | `0` = metrics only, no GCS artifacts      |

This runs, in order:

1. `./scripts/run-gru-train-and-backtest.sh` with `TRAIN_RANDOM=1`
2. `./scripts/eval-gru-seed-sweep.sh` on `latest-saved-model-metrics.json`
3. `./scripts/run-gru-promotion-backtests.sh` on the auto-selected winner

`eval-gru-seed-sweep.sh` **promotes** the best eligible model to `latest` and runs a threshold sweep. If nothing meets `MAX_FP`, it exits non-zero — try `MAX_FP=55` or more seeds.

**Manual promote** (restore a known version without retraining):

```bash
npm run build
node lib/scripts/promote-gru-model-version.js 2026-05-31-f69a03d3
npm run backtest:promotion
```

Log TP/FP, trust P&L, and OOS in `docs/AI_GRU_RUN_LOG.md`.

### 3. Compare saved model versions (no permanent promote)

```bash
RESTORE_WINNER=2026-05-31-f69a03d3 npm run backtest:ab -- \
  2026-05-31-2cebf7ad 2026-05-31-f69a03d3
```

Backtests each version @ 0.68, @ 0.78, and OOS @ 0.68, then restores `RESTORE_WINNER` (default: last CLI arg).

Older models trained before `spotentry2` / `targetmovez` defaults are **not** apples-to-apples on today’s feature env — see run log.

### 4. Paper trading + AI gate (before live blocking)

1. Toggle **Paper** in the app (or `toggle_paper` command).
2. Keep `AI_MODEL_BLOCK_PREDICTED_LOSSES=false`; leave `AI_MODEL_SHADOW_GATE_LOGGING=true` (defaults in `run-gru-train-and-backtest.sh`).
3. Run paper until you have enough settled trades with `aiPredWinProb`.
4. Analyze shadow impact:

```bash
npm run analyze:shadow-gate
npm run analyze:shadow-gate -- --since=2026-05-01
```

5. Enable blocking only if shadow window P&L is positive — then re-evaluate.

Settled **paper** trades are included in `train:gru` data (same as live bot trades; external imports excluded).

### 5. One-off train / debug (not for promotion)

Baseline env + single save + promotion backtests:

```bash
./scripts/run-gru-train-and-backtest.sh
# TRAIN_ITERATIONS=1 TRAIN_RANDOM=0 TRAIN_SAVE=1 BACKTEST_SWEEP=1 ./scripts/run-gru-train-and-backtest.sh
```

Direct CLI (default **5** iterations, **no** `--save` unless you pass it):

```bash
npm run train:gru -- --i=1              # metrics only, 1 run
npm run train:gru -- --i=3 --save        # 3 runs, pick best, persist winner if --save on best
npm run train:gru -- --i=10 --random --save
```

Metrics land in `functions/latest-saved-model-metrics.json` when `--save` is used.

### 6. Hyperparameter search (then confirm with seed bundle)

| Step                | Command                               | Notes                                        |
| ------------------- | ------------------------------------- | -------------------------------------------- |
| Agent / manual grid | `npm run train:gru:tune`              | 10 env bundles → `.gru-tuning-results.jsonl` |
| Bounded grid        | `npm run train:gru:tune:bounded`      | fp_weight, focal, seq length, etc.           |
| FP-focused grid     | `npm run train:gru:fp-grid`           | class weight × focal alpha                   |
| Feature ablation    | `npm run train:ablation`              | disable feature groups                       |
| Conviction only     | `npm run train:gru:ablate-conviction` | with vs without conviction group             |

Winners from tune scripts are **val metrics only**. Always confirm with:

```bash
TRAIN_ITERATIONS=10 npm run train:gru:seed-bundle
```

Apply durable defaults to `functions/src/config/index.ts` only when a bundle winner beats the incumbent on **full backtest**, not val alone.

### 7. Tabular baseline (sanity check vs GRU)

```bash
npm run train:tabular
npm run backtest:tabular -- --threshold=0.68
npm run backtest:tabular -- --oos --threshold=0.68
```

---

## `package.json` script reference

All paths relative to `functions/package.json`.

### GRU training

| Script                                | What it does                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------ |
| `npm run train:gru`                   | Build + `train-gru.js`. Flags: `--i=N`, `--save`, `--random`. Default **5** runs, no save. |
| `npm run train:gru:seed-bundle`       | `run-gru-seed-bundle.sh` — N random trains, eval sweep, promote winner, promotion trio.    |
| `npm run train:gru:tune`              | `run-gru-tuning-iterations.sh` — 10 hypothesis env runs, JSONL summary.                    |
| `npm run train:gru:tune:bounded`      | `run-gru-bounded-tune.sh` — bounded hyperparam grid (metrics-only).                        |
| `npm run train:gru:fp-grid`           | `run-fp-focus-gru-grid.sh` — focal / class-weight grid.                                    |
| `npm run train:ablation`              | Feature-group ablation training.                                                           |
| `npm run train:gru:ablate-conviction` | Conviction group on vs off.                                                                |
| `npm run train:tabular`               | Last-step MLP baseline (same labels / features).                                           |

### GRU evaluation & promotion

| Script                        | What it does                                                                                                                                                                                          |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run backtest`            | Full-history backtest on **Firestore `latest`** model. Data + metrics: [`docs/BACKTEST.md`](docs/BACKTEST.md). Auto-refreshes precision/recall/specificity Cursor canvases. |
| `npm run backtest:canvases`   | Regenerate backtest metric canvases from archived JSON (no new backtest run).                                                                                               |
| `npm run backtest:promotion`  | Runs three backtests on **current `latest`** model (no train/promote): full history @0.68, full @0.78, OOS @0.68. See [What `npm run backtest:promotion` does](#what-npm-run-backtestpromotion-does). |
| `npm run backtest:ab`         | Multi-version compare; restores `RESTORE_WINNER`.                                                                                                                                                     |
| `npm run backtest:fp-eval`    | FP-focused backtest pair script.                                                                                                                                                                      |
| `npm run analyze:shadow-gate` | Shadow “would block” vs actual P&L on settled trades.                                                                                                                                                 |

**Shell helpers (no npm alias):**

| Script                                                                 | What it does                                                                    |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `./scripts/run-gru-train-and-backtest.sh`                              | Baseline env + `train:gru` + `backtest:promotion`; optional `BACKTEST_SWEEP=1`. |
| `./scripts/eval-gru-seed-sweep.sh [metrics.json] [threshold] [max_fp]` | Backtest each saved run; pick max TP with FP ≤ cap; **promote** winner.         |
| `./scripts/run-gru-promotion-backtests.sh`                             | Same as `npm run backtest:promotion` (three backtests).                         |
| `./scripts/run-gru-model-ab-compare.sh <versions...>`                  | Head-to-head table.                                                             |
| `node lib/scripts/promote-gru-model-version.js <modelVersion>`         | Copy GCS run → `latest`, update `bot/aiModel`.                                  |
| `npm run migrate:results-names`                                        | One-time: rename legacy dated archives → `<modelVersion>.json`.                 |

### Results file layout

GRU artifacts live under `functions/src/gru/` (paths relative to `functions/` cwd):

| Path                                                                                    | Contents                                                                                                                                                                            |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/gru/datasets/synthetic-settled.jsonl`                                                  | Optional synthetic training rows (`npm run build:synthetic-dataset`; merge only when `AI_TRAINING_SYNTHETIC_JSONL` points at this file — default env is `none`).                  |
| `src/gru/reports/backtesting/5-31-2026/2026-05-31-f69a03d3.json`                        | Backtest archive; date folder from the model version prefix (`YYYY-MM-DD` → `M-D-YYYY`). `slices`: `full@0.68`, `full@0.78`, `oos@0.68` after `backtest:promotion` / `backtest:ab`. |
| `src/gru/reports/training/5-31-2026/2026-05-31-f69a03d3.json`                           | Training bundle for the promoted / best run; other seed-bundle runs get their own dated `{version}.json`.                                                                           |
| `latest-saved-model-metrics.json`                                                       | Last `--save` train summary (all runs in one file).                                                                                                                                 |

When a run payload has no `modelVersion`, scripts fall back to timestamped `backtest-metrics-{H-MM}.json` / `model-metrics-{H-MM}.json` in the same dated folders.

`npm run backtest:ab` writes/updates one JSON per version compared. If legacy archives landed under old roots (`backtesting-results/`, `training-results/`), run `npm run migrate:results-names`.

### Data & trade maintenance

| Script                            | What it does                                           |
| --------------------------------- | ------------------------------------------------------ |
| `npm run backfill:spot-entry`     | Backfill entry spot / RSI / momentum on trades.        |
| `npm run verify:spot-entry`       | Spot-entry coverage after backfill.                    |
| `npm run backfill:paper:flag`     | Set `paperTrade` on legacy rows (order-id heuristic).  |
| `npm run reset:paper:trades`      | Delete **paper** trade docs only (CLI; not app reset). |
| `npm run build:synthetic-dataset` | Build synthetic JSONL for optional training mix-in.    |
| `npm run dump:trades`             | Export trades for inspection.                          |
| `npm run reconcile:trade:pnl`     | Reconcile settlement P&L.                              |

### Analysis & audits (non-GRU)

| Script                             | What it does                   |
| ---------------------------------- | ------------------------------ |
| `npm run analyze:trades`           | Trade analysis.                |
| `npm run analyze:losses`           | Loss breakdown.                |
| `npm run audit:kalshi:settlements` | Bot P&L vs Kalshi settlements. |
| `npm run repair:implausible:pnl`   | Repair bad P&L rows.           |
| `npm run measure:rsi-15m-yes`      | RSI 15m YES gate measurement.  |
| `npm run get:configs`              | Dump effective config.         |

### Build & native TF

| Script                             | What it does                                  |
| ---------------------------------- | --------------------------------------------- |
| `npm run build`                    | `tsc` → `lib/` (most scripts run this first). |
| `npm run test`                     | Vitest.                                       |
| `npm run install:tfjs-node-native` | Native TF backend for faster training.        |

---

## `train:gru` CLI flags

| Flag                       | Effect                                                                           |
| -------------------------- | -------------------------------------------------------------------------------- |
| `--i=N` / `--iterations=N` | Number of training runs (default **5**).                                         |
| `--save`                   | Persist best run to GCS + update metrics JSON; required for promotion artifacts. |
| `--random`                 | Different seed per iteration (`baseSeed + i`).                                   |

Examples:

```bash
npm run train:gru -- --i=1
npm run train:gru -- --i=10 --random --save
```

## `backtest` CLI flags

```bash
npm run backtest -- --help
```

| Flag               | Effect                                              |
| ------------------ | --------------------------------------------------- |
| `--threshold=0.68` | Predicted-win cutoff (overrides env default).       |
| `--oos`            | Only validation tail (`AI_MODEL_VALIDATION_SPLIT`). |
| `--sweep`          | Grid search thresholds for trust P&L.               |
| `--limit=N`        | Last N sequences only.                              |
| `--json-out=path`  | Write JSON report.                                  |

**Metrics:** trust **pred-win @ threshold** P&L is the model-relevant number. “Dataset P&L (all rows)” is the same for every model and is not a model score.

---

## Promotion checklist

1. Optional: `npm run verify:spot-entry` if you suspect missing spot fields (not required every train).
2. `TRAIN_ITERATIONS=10 npm run train:gru:seed-bundle` (or manual promote + `backtest:promotion`).
3. Log in `docs/AI_GRU_RUN_LOG.md`: TP/FP @ 0.68, @ 0.78, OOS @ 0.68, trust P&L, AUC.
4. Optional: `npm run backtest:ab` vs incumbent.
5. Paper + `analyze:shadow-gate` before enabling `AI_MODEL_BLOCK_PREDICTED_LOSSES`.

**Guardrails (run log convention):** TP/FP @ **0.68**, **FP ≤ 35** (or document explicit tradeoff, e.g. `f69a03d3` @ 39 FP), recall ≥ ~40%.

---

## What to avoid

- Promoting from one `--i=3 --save` without a seed bundle.
- Comparing backtests across **different** `AI_MODEL_DISABLE_FEATURE_GROUPS` without noting schema drift.
- Enabling `AI_MODEL_BLOCK_PREDICTED_LOSSES` before a positive shadow window.
- Assuming scheduled `train:gru` (cron every 6h) replaces a deliberate seed bundle — it can overwrite `latest` with an unseeded run if `--save` is on.

---

## Related files

| Path                                              | Purpose                             |
| ------------------------------------------------- | ----------------------------------- |
| `functions/scripts/run-gru-train-and-backtest.sh` | Default training env exports        |
| `functions/src/config/index.ts`                   | Runtime + env defaults              |
| `docs/AI_GRU_RUN_LOG.md`                          | Promotion history & baselines       |
| `docs/BACKTEST.md`                                | What backtest evaluates & CLI flags |
| `.cursor/skills/train/SKILL.md`                   | Agent-driven tuning loop (`/train`) |

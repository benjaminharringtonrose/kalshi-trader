# AI Model Flow (Current Config)

This document describes how the AI model currently works across training, inference, and live trade gating in `functions/`.

## End-to-End Diagram

```mermaid
flowchart TD
    A[Settled trades from Firestore] --> B[Sequence dataset builder]
    B --> B1[Feature vectors + normalization]
    B --> B2[Optional deadzone label exclusion]
    B --> B3[Train/Val split]
    B3 --> C[Model build]

    C --> C1[GRU trunk]
    C1 --> C2[Optional layer norm]
    C2 --> C3[Dropout + Dense head(s)]
    C3 --> D[Training]

    D --> D1[Optional class weighting]
    D --> D2[Optional focal loss]
    D --> D3[Optional balanced minibatch oversample]
    D --> D4[Restore best epoch weights by loss objective: PR-AUC loss, FN cost, val_loss]

    D4 --> E[Validation inference]
    E --> E1[Temperature fit on first half of val when nVal>=8; metrics on second half]
    E1 --> E2[Metrics + Brier + PR-AUC loss + FN cost + threshold sweep + reliability buckets]
    E2 --> F[Optional model artifact persistence to Storage]
    F --> G[Status metadata saved to Firestore]

    G --> H[Live inference load latest model + metadata]
    H --> H1[Build sequence from recent trades + current signal]
    H1 --> H2[Predict p(win), apply temperature]
    H2 --> H3[Label win/loss at confidenceThreshold]
    H3 --> I[Executor decision gates]

    I --> I1[Skip if estimated PnL < $0.50]
    I --> I2{blockPredictedLosses ON<br/>and p below threshold?}
    I2 -->|Yes, label loss| SKIP[Skip entry]
    I2 -->|No| I3[Optional size mult if predicted win]
    I3 --> J[Place order]
```

## How GRU Works

### Sequence-Level View

```mermaid
flowchart LR
    X[Input sequence\nshape: batch,time,features] --> H0[h0 initial hidden state]
    X --> C1[GRU Cell t=1]
    H0 --> C1
    C1 --> H1[h1]

    X --> C2[GRU Cell t=2]
    H1 --> C2
    C2 --> H2[h2]

    X --> C3[...]
    H2 --> C3
    C3 --> HT[h_t final hidden state]

    HT --> Y[Dense layer(s)\n-> sigmoid p(win)]
```

### Gate-Level View (Single Timestep)

```mermaid
flowchart TD
    A[x_t current input] --> Z1[Linear + sigmoid -> z_t update gate]
    B[h_t-1 previous hidden] --> Z1

    A --> R1[Linear + sigmoid -> r_t reset gate]
    B --> R1

    A --> Hcand[Linear + tanh -> h_tilde candidate]
    B --> RH[r_t ⊙ h_t-1]
    RH --> Hcand

    Hcand --> Mix[(1 - z_t) ⊙ h_tilde]
    B --> Keep[z_t ⊙ h_t-1]
    Z1 --> Keep
    Z1 --> Mix
    Keep --> Out[h_t new hidden state]
    Mix --> Out
```

Quick intuition:

- `r_t` decides how much old memory is used to form the candidate state.
- `z_t` decides how much old hidden state is kept vs overwritten.
- Final update: `h_t = z_t * h_t-1 + (1 - z_t) * h_tilde`.

## Training Flow

Training entrypoint is `functions/src/scripts/train-gru.ts`, which calls `trainAndPersistGruModel()` in `functions/src/gru/training/trainer.ts`.

1. Load settled trades via `loadSettledTradesForGruTraining()` in `functions/src/gru/datasets/training-data.ts`: **Firestore** settled bot trades (Kalshi portfolio imports with `external: true` are excluded) plus optional **JSONL** synthetic rows when `AI_TRAINING_SYNTHETIC_JSONL` is set to a path (default env **`none`** — no merge). Set `AI_TRAINING_SYNTHETIC_JSONL=src/gru/datasets/synthetic-settled.jsonl` to merge the default synthetic file after `npm run build:synthetic-dataset`. Synthetic rows are generated offline (see below); they are **not** inserted into Firestore by default. Skip if merged count is below `minSettledTrades`.
2. Build sequence dataset via `buildSequenceDataset()` in `functions/src/gru/training/features.ts`. The schema is **30 features** (`AI_FEATURE_NAMES`). Optional ablation: env `AI_MODEL_DISABLE_FEATURE_GROUPS` is a comma list. **Default** (also applied at train/inference entry if unset) is **empty** via `DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS` — all groups (`market`, `microstructure`, `time`, `conviction`, `spotentry`, `spotentry2`) stay on unless listed. Compare with vs without `conviction` via `cd functions && npm run train:gru:ablate-conviction`.
3. Build model architecture from config:
   - recurrent core: GRU
   - optional layer norm
   - dense head (or optional two-head setup)
4. Apply imbalance strategy from config:
   - optional auto class weighting + multiplier
   - optional focal loss
   - optional balanced minibatch oversampling
5. Train for `epochs`. Each epoch (when validation has at least two rows) scores validation with raw win-head probabilities at the configured decision threshold: **`valPrAucLoss`** (PR-AUC treating **loss as the positive class**, via score `1 - p` — higher is better at ranking losses), **`valFnPnlWeightedLoss`** (sum of positive P&L on false negatives at that threshold; persisted runs may also include legacy alias **`valFnPnlWeightedCost`**), and **`val_loss`**. Weights from the best epoch use the **same ordering as multi-run `pickBestRun`** in `scripts/train-gru.ts`: maximize `valPrAucLoss`, then minimize `valFnPnlWeightedLoss`, then minimize `val_loss`. If those scores are unavailable, we fall back to best `val_loss` only.
6. After training, run validation predictions again on the **full** validation tensor. When there are at least eight validation rows, the first **half** (time-ordered) is used **only** to fit optional temperature scaling; **all reported validation metrics**, Brier, confusion at the live threshold, PR-AUC loss, FN cost, **threshold sweep** (Trust P&L), and **reliability buckets** use the **second half** with temperature applied. With fewer than eight rows, temperature is fit on the full validation set and metrics use the same slice (no holdout split).
7. Save run summary (including `recommendedValThreshold`, sweep JSON, reliability JSON, `checkpointSelectionEpoch`); optionally persist model artifacts and metadata (`model.json`, weights, normalization, calibration temperature, same JSON fields where applicable).

### Synthetic settled dataset (optional, larger N)

Hypothetical **YES** trades on **settled** crypto markets (same universe filters as the scanner) can be appended for training only:

- **Build JSONL:** from `functions/`, run `npm run build:synthetic-dataset` (default `--out src/gru/datasets/synthetic-settled.jsonl`). Optional: `--max-historical-pages=N` (default `AI_SYNTHETIC_HISTORICAL_MARKET_PAGES`, often `0`), `--min-settled-ts` / `--max-settled-ts`, `--skip-live`. Tunables: `AI_SYNTHETIC_ENTRY_MINUTES_BEFORE_CLOSE` (default 10), `AI_SYNTHETIC_TAKER_FEE` (default `0.01`).
- **Train with merge:** set `AI_TRAINING_SYNTHETIC_JSONL=src/gru/datasets/synthetic-settled.jsonl` (relative paths resolve from `functions/` cwd), or leave at default `none` to skip. Optional cap: `AI_TRAINING_SYNTHETIC_MAX_ROWS`. Trainer logs real vs synthetic counts and merged win rate.
- **Caveat:** labels use a **declared** entry rule (1m candle close near `close_time`, fixed fees)—not identical to live execution. **`npm run backtest`** evaluates **Firestore** settled trades only (no synthetic JSONL); see [BACKTEST.md](./BACKTEST.md) for sequence construction, external-import inclusion, and how that differs from `loadSettledTradesForGruTraining`.

### Checkpoint vs multi-run pick vs live gate

| Stage                                          | What is optimized / compared                                                                                                                                                                                                                                   |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Per-epoch checkpoint (single train)**        | Same composite as above on **raw** epoch validation predictions (temperature not refit each epoch for speed).                                                                                                                                                  |
| **`pickBestRun` (CLI `--i` / `--iterations`)** | Compares **completed** runs using each run’s final summary `valPrAucLoss`, `valFnPnlWeightedLoss`, `valLoss` — aligned with the checkpoint objective on the metrics holdout.                                                                                   |
| **Live executor**                              | **`blockPredictedLosses`** (default **off**): when on, entry requires `aiPredLabel === "win"` (`p >= confidenceThreshold`, default **0.78** in env). Analytics “would take” iff `p >= threshold`; see `functions/src/gru/evaluation/ai-gate.ts` and `ai-gate-parity.test.ts`. |

## Inference Flow

Inference lives in `functions/src/gru/models/inference.ts`.

1. Load latest model status from Firestore.
2. Download latest model files from Cloud Storage.
3. Build inference sequence from:
   - last `sequenceLength - 1` recent **bot** trades (`loadTradeTailForAiSequence` skips Kalshi imports with `external: true`)
   - current candidate signal as final step
4. Normalize features with saved training normalization.
5. Predict `p(win)`; if the saved graph has two outputs, **only the win head** is read (`twoHeadEnabled` defaults off in env; the second head does not affect the gate until a combined risk path is implemented).
6. Apply saved temperature calibration.
7. Return:
   - `aiPredWinProb`
   - `aiPredConfidence = max(p, 1-p)`
   - `aiPredLabel` using `confidenceThreshold`

## Trade Gating Logic

Trade execution logic is in `functions/src/bot/trade/executor.ts`.

Order of key gates:

1. Position/sizing checks and contract count.
2. **Estimated PnL gate:** skip if estimated PnL is under `$0.50`.
3. Risk manager checks.
4. **AI inference** (always attempted when a loadable model exists; stores `aiPred*` on the trade).
5. **AI block gate** (only when `AI_MODEL_BLOCK_PREDICTED_LOSSES=true`): if `aiPredLabel !== "win"` (`p < confidenceThreshold`), skip entry.
6. **AI size multiplier** (when `AI_MODEL_DECISION_MULTIPLIER > 1`): scale contracts for predicted **win** labels, subject to risk, depth, and min estimated P&L.
7. Place paper/live order and save trade data.

## Notes On Semantics

- Strike / spot context: the model is trained on **settlement P&L sign**, not a standalone “spot above/below strike” label; strike distance is an **input feature**. See [AI_TRADE_OUTCOME_AND_STRIKE.md](./AI_TRADE_OUTCOME_AND_STRIKE.md).
- Threshold controls **win vs loss classification** and gating (no separate lower/upper bounds).
- Training can run metrics-only by default (`npm run train:gru`) and only persist with `npm run train:gru -- --save`. Each run archives metrics to `functions/src/gru/reports/training/{M-D-YYYY}/{modelVersion}.json` when a version is present (Eastern date folder); otherwise `model-metrics-{H-MM}.json` in the same folder.
- Iteration count: `--i=N` (alias `--iterations=N`; default `5`).
- Randomized multi-run seeds can be enabled with `--random`:
  - `cd functions && npm run train:gru -- --random --i=5`
  - each iteration uses a different seed and logs it in the run header.

## Individual Feature Ablation

Use `train:ablation` to run a one-pass flip test over all individual features:

- command: `cd functions && npm run train:ablation`
- per run: `train-gru --i=1`
- baseline: default feature config
- then for each feature in `AI_FEATURE_NAMES`:
  - if enabled by default, disable that feature
  - if disabled by default via group, enable only that feature while keeping peers disabled

Outputs:

- JSONL rows at `functions/.gru-ablation-results.jsonl`
- console summary table with key metrics (`valAuc`, `valLoss`, `valFpFnWeightedLoss`, `valTrustPnl`)

Expected runtime:

- total runs = `1 + AI_FEATURE_NAMES.length` (baseline + one flip per feature)
- with the current schema (**30 features**), expect **31 runs** total
- wall-clock estimate on typical laptop: about **2-4 minutes per run** (often ~70-140 minutes total)

Toggle knobs used by the ablation runner (baseline matches repo defaults in `gru-features.ts`):

- `AI_MODEL_DISABLE_FEATURE_GROUPS` — default empty (all groups on)
- `AI_MODEL_DISABLE_FEATURES` — default empty (ablation flips each feature individually)

Related shell ablations:

- `npm run train:gru:ablate-conviction` — `scripts/run-gru-conviction-ablation.sh` (conviction group on vs off)
- `bash scripts/run-gru-fp-sweep.sh` — ten train+backtest FP experiments (not per-feature)

Re-run `npm run train:ablation` after schema changes; rankings in `.gru-ablation-results.jsonl` are only valid for the feature set used in that pass. Older JSONL rows from the ~50-feature schema are not comparable to the lean set.

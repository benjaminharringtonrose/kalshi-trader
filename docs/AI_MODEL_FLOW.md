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
    I --> I2{blockInBandLosses ON<br/>and p in band?}
    I2 -->|Yes, label loss| SKIP[Skip entry]
    I2 -->|No / out of band| I3[Optional size mult if in-band win]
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

Training entrypoint is `functions/src/scripts/train-gru.ts`, which calls `trainAndPersistGruModel()` in `functions/src/ml/gru-trainer.ts`.

1. Load settled trades via `loadSettledTradesForGruTraining()` in `functions/src/ml/training-data.ts`: **Firestore** settled bot trades (Kalshi portfolio imports with `external: true` are excluded) plus **JSONL** synthetic rows when `ml-datasets/synthetic-settled.jsonl` exists under the `functions/` cwd (default), unless `AI_TRAINING_SYNTHETIC_JSONL=none` / `off` / `0`. Set `AI_TRAINING_SYNTHETIC_JSONL` to another path to override. Synthetic rows are generated offline (see below); they are **not** inserted into Firestore by default. Skip if merged count is below `minSettledTrades`.
2. Build sequence dataset via `buildSequenceDataset()` in `functions/src/ml/gru-features.ts`. Optional feature ablation: env `AI_MODEL_DISABLE_FEATURE_GROUPS` is a comma list. **Default** (also applied at train/inference entry if unset) is `strategy,topup` via `DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS` — **`time`**, **`targetmovez`**, **`conviction`**, and **`spotentry`** are **not** disabled by default (`hourSin`/`hourCos`/`dowSin`/`dowCos`, `targetMoveZ`, trend-strength / fee ratio, `entryRsi` / `entrySpotMomentumPct` / `nearStrikeFlag`). Compare with vs without `conviction` via `cd functions && npm run train:gru:ablate-conviction`.
3. Build model architecture from config:
   - recurrent core: GRU
   - optional layer norm
   - dense head (or optional two-head setup)
4. Apply imbalance strategy from config:
   - optional auto class weighting + multiplier
   - optional focal loss
   - optional balanced minibatch oversampling
5. Train for `epochs`. Each epoch (when validation has at least two rows) scores validation with raw win-head probabilities at the configured decision threshold: **`valPrAucLoss`** (PR-AUC treating **loss as the positive class**, via score `1 - p` — higher is better at ranking losses), **`valFnPnlWeightedLoss`** (sum of positive P&L on false negatives at that threshold; persisted runs may also include legacy alias **`valFnPnlWeightedCost`**), and **`val_loss`**. Weights from the best epoch use the **same ordering as multi-run `pickBestRun`** in `scripts/train-gru.ts`: maximize `valPrAucLoss`, then minimize `valFnPnlWeightedLoss`, then minimize `val_loss`. If those scores are unavailable, we fall back to best `val_loss` only.
6. After training, run validation predictions again on the **full** validation tensor. When there are at least eight validation rows, the first **half** (time-ordered) is used **only** to fit optional temperature scaling; **all reported validation metrics**, Brier, confusion at the live threshold, PR-AUC loss, FN cost, in-bounds **threshold sweep** (Trust P&L), and **reliability buckets** use the **second half** with temperature applied. With fewer than eight rows, temperature is fit on the full validation set and metrics use the same slice (no holdout split).
7. Save run summary (including `recommendedValThreshold`, sweep JSON, reliability JSON, `checkpointSelectionEpoch`); optionally persist model artifacts and metadata (`model.json`, weights, normalization, calibration temperature, same JSON fields where applicable).

### Synthetic settled dataset (optional, larger N)

Hypothetical **YES** trades on **settled** crypto markets (same universe filters as the scanner) can be appended for training only:

- **Build JSONL:** from `functions/`, run `npm run build:synthetic-dataset -- --out ml-datasets/synthetic-settled.jsonl`. Optional: `--max-historical-pages=N` (default `AI_SYNTHETIC_HISTORICAL_MARKET_PAGES`, often `0`), `--min-settled-ts` / `--max-settled-ts`, `--skip-live`. Tunables: `AI_SYNTHETIC_ENTRY_MINUTES_BEFORE_CLOSE` (default 10), `AI_SYNTHETIC_TAKER_FEE` (default `0.01`).
- **Train with merge:** by default the trainer loads `ml-datasets/synthetic-settled.jsonl` if present. Set `AI_TRAINING_SYNTHETIC_JSONL` to a different path (relative paths resolve from `functions/` cwd), or `none` to skip. Optional cap: `AI_TRAINING_SYNTHETIC_MAX_ROWS`. Trainer logs real vs synthetic counts and merged win rate.
- **Caveat:** labels use a **declared** entry rule (1m candle close near `close_time`, fixed fees)—not identical to live execution. **`npm run backtest`** still evaluates **Firestore** trades only unless you extend the backtest script.

### Checkpoint vs multi-run pick vs live gate

| Stage | What is optimized / compared |
| ----- | ---------------------------- |
| **Per-epoch checkpoint (single train)** | Same composite as above on **raw** epoch validation predictions (temperature not refit each epoch for speed). |
| **`pickBestRun` (CLI `--i` / `--iterations`)** | Compares **completed** runs using each run’s final summary `valPrAucLoss`, `valFnPnlWeightedLoss`, `valLoss` — aligned with the checkpoint objective on the metrics holdout. |
| **Live executor** | **`blockInBandLosses`** (default **off**): when on and `p` is in-band, entry requires `aiPredLabel === "win"` (`p >= confidenceThreshold`, default **0.78** in env). Out-of-band entries are never blocked by AI. Analytics “would take” matches **out-of-band always take** and **in-band take iff** `p >= threshold`; see `functions/src/ml/ai-gate.ts` and `ai-gate-parity.test.ts`. |

## Inference Flow

Inference lives in `functions/src/ml/gru-inference.ts`.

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
5. **AI block gate** (only when `AI_MODEL_BLOCK_IN_BAND_LOSSES=true`): if `p` is inside `[confidenceLowerBound, confidenceUpperBound]` and `aiPredLabel !== "win"`, skip entry.
6. **AI size multiplier** (when `AI_MODEL_DECISION_MULTIPLIER > 1`): scale contracts for in-band **win** labels, subject to risk, depth, and min estimated P&L.
7. Place paper/live order and save trade data.

## Notes On Semantics

- Strike / spot context: the model is trained on **settlement P&L sign**, not a standalone “spot above/below strike” label; strike distance is an **input feature**. See [AI_TRADE_OUTCOME_AND_STRIKE.md](./AI_TRADE_OUTCOME_AND_STRIKE.md).
- Bounds control **when AI is allowed to influence** decisions.
- Threshold controls **win vs loss classification**.
- Training can run metrics-only by default (`npm run train:gru`) and only persist with `npm run train:gru -- --save`. Each run archives metrics to `functions/training-results/{M-D-YYYY}/model-metrics-{H-MM}.json` (Eastern time).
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
- with current feature count, expect roughly **45 runs** total
- wall-clock estimate on typical laptop: about **2-4 minutes per run** (often ~90-180 minutes total)

Toggle knobs used by the ablation runner:

- `AI_MODEL_DISABLE_FEATURE_GROUPS` (group-level toggles)
- `AI_MODEL_DISABLE_FEATURES` (individual feature toggles)

## Latest Ablation Ranking (2026-04-26)

Source: `functions/.gru-ablation-results.jsonl` summary table from `npm run train:ablation`.

Primary ranking metric: **lower `valFpFnWeightedLoss` is better**.

### Full ranking (best to worst by `valFpFnWeightedLoss`)

| Rank | Feature | Flip | valFpFnWeightedLoss | valTrustPnl | valAuc | valLoss |
|---:|---|---:|---:|---:|---:|---:|
| 1 | regimeVolatilityProxy | disable | 38.63 | 220.85 | 0.8416 | 0.0558 |
| 2 | isNoSide | disable | 64.74 | 194.74 | 0.7080 | 0.0780 |
| 3 | adverseDriftProxy | disable | 80.76 | 178.72 | 0.5973 | 0.0897 |
| 4 | directionalSpreadAtEntry | disable | 81.86 | 177.62 | 0.6336 | 0.1062 |
| 5 | spreadDeteriorationDelta | disable | 86.88 | 172.60 | 0.3836 | 0.0751 |
| 6 | entryTrendVolatility | disable | 88.39 | 171.09 | 0.5630 | 0.0528 |
| 7 | edgePct | disable | 89.11 | 170.37 | 0.3416 | 0.1654 |
| 8 | trendUpStrength | disable | 90.79 | 168.69 | 0.4943 | 0.0557 |
| 9 | dowCos | enable | 91.12 | 168.36 | 0.3817 | 0.0552 |
| 10 | isStrategyMomentum | enable | 99.21 | 160.27 | 0.5782 | 0.1563 |
| 11 | depthInstabilityProxy | disable | 101.07 | 158.41 | 0.3569 | 0.1019 |
| 12 | isMarketBnb | disable | 102.28 | 157.20 | 0.3893 | 0.2046 |
| 13 | isYesSide | disable | 103.65 | 155.83 | 0.5725 | 0.0710 |
| 14 | isMarketEth | disable | 107.49 | 151.99 | 0.5229 | 0.0834 |
| 15 | isMarketHype | disable | 107.93 | 151.55 | 0.1756 | 0.1589 |
| 16 | isTopUp | enable | 110.46 | 149.02 | 0.4027 | 0.0587 |
| 17 | isMarketSol | disable | 111.07 | 148.41 | 0.3588 | 0.0938 |
| 18 | combinedSpreadAtEntry | disable | 112.16 | 147.32 | 0.6641 | 0.0552 |
| 19 | hourCos | enable | 115.34 | 144.14 | 0.3378 | 0.0729 |
| 20 | entryTrendDisplacement | disable | 118.93 | 140.55 | 0.3225 | 0.1222 |
| 21 | hourSin | enable | 122.76 | 136.72 | 0.2691 | 0.0586 |
| 22 | trendChosenStrength | disable | 123.24 | 136.24 | 0.5859 | 0.0590 |
| 23 | entryDepthImbalance | disable | 126.66 | 132.82 | 0.1641 | 0.0618 |
| 24 | trendDownStrength | disable | 146.88 | 112.60 | 0.2023 | 0.0672 |
| 25 | feeToNotionalRatio | disable | 160.25 | 99.23 | 0.3206 | 0.1916 |
| 26 | isStrategyDirectional | enable | 160.34 | 99.14 | 0.7347 | 0.1196 |
| 27 | targetMoveZ | enable | 163.64 | 95.84 | 0.3664 | 0.0627 |
| 28 | yesContracts | disable | 167.70 | 91.78 | 0.5439 | 0.0632 |
| 29 | isMarketOther | disable | 172.64 | 86.84 | 0.3702 | 0.2036 |
| 30 | directionalSpotVsStrikePct | disable | 181.32 | 78.16 | 0.5324 | 0.1088 |
| 31 | isMarketXrp | disable | 186.02 | 73.46 | 0.4427 | 0.0648 |
| 32 | dowSin | enable | 198.22 | 61.26 | 0.1927 | 0.0646 |
| 33 | entryLogVolume | disable | 199.09 | 60.39 | 0.3034 | 0.0635 |
| 34 | noContracts | disable | 209.58 | 49.90 | 0.5191 | 0.0686 |
| 35 | minutesToClose | disable | 210.10 | 49.38 | 0.4523 | 0.1129 |
| 36 | minutesToCloseLe3 | disable | 215.10 | 44.38 | 0.2672 | 0.1503 |
| 37 | minutesToCloseLe5 | disable | 218.63 | 40.85 | 0.4141 | 0.0950 |
| 38 | eventProximityScore | disable | 225.37 | 34.11 | 0.3531 | 0.2606 |
| 39 | minutesToCloseLe8 | disable | 226.84 | 32.64 | 0.2347 | 0.0707 |
| 40 | totalFees | disable | 230.70 | 28.78 | 0.3473 | 0.0669 |
| 41 | isMarketDoge | disable | 238.36 | 21.12 | 0.3244 | 0.1224 |
| 42 | totalCost | disable | 240.51 | 18.97 | 0.3779 | 0.0674 |
| 43 | entryLogDirectionalDepth | disable | 266.55 | -7.07 | 0.3263 | 0.0759 |
| 44 | isMarketBtc | disable | 275.31 | -15.83 | 0.2500 | 0.0671 |

### Suggested short list for confirmation

Before changing defaults, rerun top candidates with repeated seeds (e.g. `--random --i=5`) and compare means/variance:

- disable: `regimeVolatilityProxy`, `isNoSide`, `adverseDriftProxy`, `directionalSpreadAtEntry`
- enable: `dowCos`, `isStrategyMomentum`

This table is from a single ablation pass and should be treated as a screening result, not a final default decision.

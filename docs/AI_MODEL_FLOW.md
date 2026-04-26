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

    C --> C1[GRU or LSTM trunk]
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
    I --> I2[If AI enabled and p in bounds, require label == win]
    I2 --> J[Place order or skip]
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

Training entrypoint is `functions/src/scripts/train-lstm.ts`, which calls `trainAndPersistLstmModel()` in `functions/src/ml/lstm-trainer.ts`.

1. Load settled trades; skip if below `minSettledTrades`.
2. Build sequence dataset via `buildSequenceDataset()` in `functions/src/ml/lstm-features.ts`. Optional feature ablation: env `AI_MODEL_DISABLE_FEATURE_GROUPS` is a comma list. **Default** (also applied at train/inference entry if unset) is `strategy,time,topup` via `DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS` — the **`conviction`** group is **not** listed so the last four inputs (chosen/up/down trend strengths and fee-to-notional) are **on by default**, independent of the `microstructure` toggle. Compare with vs without `conviction` via `cd functions && npm run train:lstm:ablate-conviction` (two full `train:lstm` runs; ~7–10 minutes total on a typical laptop).
3. Build model architecture from config:
   - recurrent core: `gru` (default) or `lstm`
   - optional layer norm
   - dense head (or optional two-head setup)
4. Apply imbalance strategy from config:
   - optional auto class weighting + multiplier
   - optional focal loss
   - optional balanced minibatch oversampling
5. Train for `epochs`. Each epoch (when validation has at least two rows) scores validation with raw win-head probabilities at the configured decision threshold: **`valPrAucLoss`** (PR-AUC treating **loss as the positive class**, via score `1 - p` — higher is better at ranking losses), **`valFnPnlWeightedCost`** (sum of positive P&L on false negatives at that threshold), and **`val_loss`**. Weights from the best epoch use the **same ordering as multi-run `pickBestRun`** in `scripts/train-lstm.ts`: maximize `valPrAucLoss`, then minimize `valFnPnlWeightedCost`, then minimize `val_loss`. If those scores are unavailable, we fall back to best `val_loss` only.
6. After training, run validation predictions again on the **full** validation tensor. When there are at least eight validation rows, the first **half** (time-ordered) is used **only** to fit optional temperature scaling; **all reported validation metrics**, Brier, confusion at the live threshold, PR-AUC loss, FN cost, in-bounds **threshold sweep** (Trust P&L), and **reliability buckets** use the **second half** with temperature applied. With fewer than eight rows, temperature is fit on the full validation set and metrics use the same slice (no holdout split).
7. Save run summary (including `recommendedValThreshold`, sweep JSON, reliability JSON, `checkpointSelectionEpoch`); optionally persist model artifacts and metadata (`model.json`, weights, normalization, calibration temperature, same JSON fields where applicable).

### Checkpoint vs multi-run pick vs live gate

| Stage | What is optimized / compared |
| ----- | ---------------------------- |
| **Per-epoch checkpoint (single train)** | Same composite as above on **raw** epoch validation predictions (temperature not refit each epoch for speed). |
| **`pickBestRun` (CLI `--iterations`)** | Compares **completed** runs using each run’s final summary `valPrAucLoss`, `valFnPnlWeightedCost`, `valLoss` — now aligned with the checkpoint objective on the metrics holdout. |
| **Live executor** | Uses **runtime** `confidenceLowerBound` / `confidenceUpperBound` / `confidenceThreshold`: if AI is enabled and `p` is in-band, entry requires `aiPredLabel === "win"` (`p >= confidenceThreshold`). Analytics “would take” without a stored label matches **out-of-band always take** and **in-band take iff** `p >= threshold`; see `functions/src/ml/ai-gate.ts` and `ai-gate-parity.test.ts`. |

## Inference Flow

Inference lives in `functions/src/ml/lstm-inference.ts`.

1. Load latest model status from Firestore.
2. Download latest model files from Cloud Storage.
3. Build inference sequence from:
   - last `sequenceLength - 1` recent trades
   - current candidate signal as final step
4. Normalize features with saved training normalization.
5. Predict `p(win)`; if the saved graph has two outputs, **only the win head** is read (`twoHeadEnabled` defaults off in env; the second head does not affect the gate until a combined risk path is implemented).
6. Apply saved temperature calibration.
7. Return:
   - `aiPredWinProb`
   - `aiPredConfidence = max(p, 1-p)`
   - `aiPredLabel` using `confidenceThreshold`

## Trade Gating Logic

Trade execution logic is in `functions/src/bot/executor.ts`.

Order of key gates:

1. Position/sizing checks and contract count.
2. **Estimated PnL gate** (new): skip if estimated PnL is under `$0.50`.
3. Risk manager checks.
4. AI inference and AI gate:
   - AI influences decision only when prediction is inside `[confidenceLowerBound, confidenceUpperBound]`.
   - Inside that range, trade is allowed only if `aiPredLabel === "win"` (label computed using `confidenceThreshold`).
5. If all checks pass, place paper/live order and save trade data.

## Notes On Semantics

- Bounds control **when AI is allowed to influence** decisions.
- Threshold controls **win vs loss classification**.
- Training can run metrics-only by default (`npm run train:lstm`) and only persist with `npm run train:lstm -- --save`.
- Iteration count for train script can be changed with `--iterations=N` (default stays `5`).
- Randomized multi-run seeds can be enabled with `--random`:
  - `cd functions && npm run train:lstm -- --random --iterations=5`
  - each iteration uses a different seed and logs it in the run header.

## Individual Feature Ablation

Use `train:ablation` to run a one-pass flip test over all individual features:

- command: `cd functions && npm run train:ablation`
- per run: `train-lstm --iterations=1`
- baseline: default feature config
- then for each feature in `AI_FEATURE_NAMES`:
  - if enabled by default, disable that feature
  - if disabled by default via group, enable only that feature while keeping peers disabled

Outputs:

- JSONL rows at `functions/.lstm-ablation-results.jsonl`
- console summary table with key metrics (`valAuc`, `valLoss`, `valFpFnWeightedLoss`, `valTrustPnl`)

Expected runtime:

- total runs = `1 + AI_FEATURE_NAMES.length` (baseline + one flip per feature)
- with current feature count, expect roughly **45 runs** total
- wall-clock estimate on typical laptop: about **2-4 minutes per run** (often ~90-180 minutes total)

Toggle knobs used by the ablation runner:

- `AI_MODEL_DISABLE_FEATURE_GROUPS` (group-level toggles)
- `AI_MODEL_DISABLE_FEATURES` (individual feature toggles)

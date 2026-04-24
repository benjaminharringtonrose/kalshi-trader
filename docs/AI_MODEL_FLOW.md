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
    D --> D4[Restore best epoch weights by val_loss]

    D4 --> E[Validation inference]
    E --> E1[Optional temperature calibration]
    E1 --> E2[Metrics: valAuc, valLoss, valPrAucLoss, valBrier, specificity, FN cost]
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
2. Build sequence dataset via `buildSequenceDataset()` in `functions/src/ml/lstm-features.ts`.
3. Build model architecture from config:
   - recurrent core: `gru` (default) or `lstm`
   - optional layer norm
   - dense head (or optional two-head setup)
4. Apply imbalance strategy from config:
   - optional auto class weighting + multiplier
   - optional focal loss
   - optional balanced minibatch oversampling
5. Train for `epochs`, track best `val_loss`, restore best weights.
6. Run validation predictions and compute metrics.
7. If calibration enabled, fit temperature on validation and evaluate using calibrated probabilities.
8. Save run summary; optionally persist model artifacts and metadata (`model.json`, weights, normalization, calibration temperature).

## Inference Flow

Inference lives in `functions/src/ml/lstm-inference.ts`.

1. Load latest model status from Firestore.
2. Download latest model files from Cloud Storage.
3. Build inference sequence from:
   - last `sequenceLength - 1` recent trades
   - current candidate signal as final step
4. Normalize features with saved training normalization.
5. Predict `p(win)`; if two-head is enabled, use the win head.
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

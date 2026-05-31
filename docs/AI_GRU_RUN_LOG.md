# GRU training run log

Living record of **manual and promoted** GRU training runs. Use this to compare experiments; update after each `train:gru -- --save` + `npm run backtest`.

**Primary score (FP focus):** Firestore backtest **FP** @ `AI_MODEL_CONFIDENCE_THRESHOLD` (default **0.68**). Also track **FN**, **precision**, **recall**, **AUC**.

Related: [AI_FP_RETRAINING_EXPERIMENTS.md](./AI_FP_RETRAINING_EXPERIMENTS.md) (ideas to try), [BACKTEST.md](./BACKTEST.md), [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md).

---

## Current baseline

| Field | Value |
| --- | --- |
| **Model version** | `2026-05-31-7237834f` |
| **GCS prefix** | `ai-models/gru/runs/2026-05-31-7237834f` |
| **Trained** | 2026-05-31 ~14:37 ET (`model-metrics-14-37.json`) |
| **Data** | Real only — `AI_TRAINING_SYNTHETIC_JSONL=none` (1,740 settled) |
| **Backtest** | `backtesting-results/5-31-2026/backtest-metrics-14-37.json` @ **0.68** |

### Baseline backtest @ 0.68

| TP | FP | FN | TN | Precision | Recall | AUC |
| --: | --: | --: | --: | ---: | ---: | ---: |
| 807 | **29** | 972 | 271 | **96.5%** | 45.4% | 0.768 |

### Baseline training config (reproduce)

```bash
AI_TRAINING_SYNTHETIC_JSONL=none
AI_MODEL_BALANCED_MINIBATCHES=false
AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER=1
AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=2
AI_MODEL_AUTO_CLASS_WEIGHT=true
AI_MODEL_SEQUENCE_LENGTH=32
AI_MODEL_CONFIDENCE_THRESHOLD=0.68
AI_MODEL_DISABLE_FEATURE_GROUPS=strategy,time,topup,targetmovez
AI_MODEL_DISABLE_FEATURES=edgePct
```

```bash
cd functions && npm run train:gru -- --i=1 --save && npm run backtest
```

**Note:** Same env as prior real-only run `f3491000`; this artifact likely differs by **seed / checkpoint epoch** (epoch 12). Reproducing weights requires the same seed and TensorFlow backend (see `restoreNotes` in `latest-saved-model-metrics.json`).

### vs previous real-only baseline (`f3491000`)

| | `7237834f` (current) | `f3491000` (previous) |
| --- | ---: | ---: |
| **FP** | **29** | 65 |
| **FN** | 972 | **861** |
| **Recall** | 45.4% | **51.6%** |
| **Precision** | **96.5%** | 93.4% |

Current baseline is **stricter** (fewer FPs, more missed wins). Pick `f3491000` if you prefer higher recall at the cost of +36 FPs on historical backtest.

---

## How to update this doc

1. After `train:gru -- --save`, copy from `functions/latest-saved-model-metrics.json` and `functions/training-results/{date}/model-metrics-*.json`.
2. After `npm run backtest`, copy confusion from `functions/backtesting-results/{date}/backtest-metrics-*.json`.
3. If the new run **beats baseline on FP** (and FN tradeoff is acceptable), move the **Current baseline** section to the new `modelVersion` and add a row to the log table.
4. Mark failed or superseded runs in **Status**; do not delete rows.

---

## Run log (newest first)

Backtest = full-history Firestore sequences unless noted. **Threshold 0.68** unless noted.

| Date (ET) | Model | Status | Synthetic | Key env delta | FP | FN | Prec | Recall | AUC | Train archive | Backtest archive |
| --- | --- | --- | ---: | --- | --: | --: | ---: | ---: | ---: | --- | --- |
| 2026-05-31 14:37 | `2026-05-31-7237834f` | **Baseline** | 0 | real-only, defaults | **29** | 972 | 96.5% | 45.4% | 0.768 | `training-results/5-31-2026/model-metrics-14-37.json` | `backtesting-results/5-31-2026/backtest-metrics-14-37.json` |
| 2026-05-31 14:34 | `2026-05-31-b57763dd` | Worse FP | 0 | `LOSS_CLASS_WEIGHT_MULTIPLIER=1.5` | 133 | 310 | 91.7% | 82.6% | 0.748 | `model-metrics-14-34.json` | `backtest-metrics-14-35-2.json` |
| 2026-05-31 14:30 | `2026-05-31-69be0f26` | Failed | 0 | `BALANCED_MINIBATCHES=true` | 0* | 1779 | — | 0% | 0.716 | `model-metrics-14-30.json` | `backtest-metrics-14-32.json` |
| 2026-05-31 14:22 | `2026-05-31-f3491000` | Prior baseline | 0 | real-only, multiplier 1 | 65 | 861 | 93.4% | 51.6% | 0.713 | `model-metrics-14-22.json` | `backtest-metrics-14-22.json` |
| 2026-05-31 14:17 | `2026-05-31-51580085` | Worse FP | 37,399 | full synthetic JSONL | 152 | 394 | 90.1% | 77.8% | 0.687 | `model-metrics-14-17.json` | `backtest-metrics-14-19.json` |
| 2026-05-30 12:57 | `2026-05-30-cdf55ec7` | Superseded | 37,399 | synthetic mix (saved before real-only push) | 122 | 485 | 91.3% | 72.5% | 0.709 | `training-results/5-30-2026/model-metrics-12-57.json` | `backtesting-results/5-30-2026/backtest-metrics-13-03.json` |

\* **69be0f26:** 0 FP because **0 predicted wins** @ 0.68 (model useless for win gate).

### Experiment notes

- **Real-only (`none`):** Adopted 2026-05-31; synthetic-heavy runs consistently had **more FPs** on Firestore backtest.
- **`BALANCED_MINIBATCHES=true`:** Train 50/50 oversample vs ~88% win val → never predicts win @ 0.68. **Do not use.**
- **`LOSS_CLASS_WEIGHT_MULTIPLIER=1.5`:** More recall, **2× FPs** vs `f3491000`. **Do not use** for FP-focused gate.
- **`7237834f` vs `f3491000`:** Same env on paper; treat as **seed/checkpoint variance** until proven repeatable with `--random --i=5`.

---

## Confusion matrices (reference)

### Baseline `7237834f` @ 0.68

|  | Actual win | Actual loss |
| --- | --: | --: |
| **Pred win** | 807 | **29** |
| **Pred loss** | 972 | 271 |

### Prior real-only `f3491000` @ 0.68

|  | Actual win | Actual loss |
| --- | --: | --: |
| **Pred win** | 917 | **65** |
| **Pred loss** | 861 | 235 |

---

## Commands

```bash
# Train + promote (metrics → training-results/ + latest-saved-model-metrics.json)
cd functions && npm run train:gru -- --i=1 --save

# Backtest promoted latest
npm run backtest
npm run backtest -- --oos
npm run backtest -- --threshold=0.72
```

Promoted model pointer: `bot/aiModel` in Firestore + `functions/latest-saved-model-metrics.json`.

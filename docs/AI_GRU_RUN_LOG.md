# GRU training run log

Living record of **manual and promoted** GRU training runs. Use this to compare experiments; update after each `train:gru -- --save` + `npm run backtest`.

**Primary score (FP focus):** Firestore backtest **FP** @ `AI_MODEL_CONFIDENCE_THRESHOLD` (default **0.68**). Also track **FN**, **precision**, **recall**, **AUC**.

Related: [AI_FP_RETRAINING_EXPERIMENTS.md](./AI_FP_RETRAINING_EXPERIMENTS.md) (ideas to try), [BACKTEST.md](./BACKTEST.md), [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md).

---

## Current baseline

| Field | Value |
| --- | --- |
| **Model version** | `2026-05-31-dbe5983e` |
| **GCS prefix** | `ai-models/gru/runs/2026-05-31-dbe5983e` (promoted to `latest`) |
| **Trained** | 2026-05-31 ~14:40 ET (`model-metrics-14-40.json`) |
| **Data** | Real only — `AI_TRAINING_SYNTHETIC_JSONL=none` |
| **Backtest** | `backtesting-results/5-31-2026/backtest-metrics-15-55.json` @ **0.68** |

### Baseline backtest @ 0.68

| TP | FP | FN | TN | Precision | Recall | AUC | **TP/FP** |
| --: | --: | --: | --: | ---: | ---: | ---: | ---: |
| 924 | **29** | 857 | 272 | **97.0%** | 51.9% | 0.826 | **31.9** |

Mean raw **p**: actual wins **0.544**, actual losses **0.485** (2082 sequences).

**Training:** checkpoint epoch **3**, calibration temperature **0.5**; val AUC **0.457**, val recall **54.6%** (holdout slice).

### Baseline training config (reproduce)

```bash
AI_TRAINING_SYNTHETIC_JSONL=none
AI_MODEL_BALANCED_MINIBATCHES=false
AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER=1
AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=2
AI_MODEL_AUTO_CLASS_WEIGHT=true
AI_MODEL_FOCAL_GAMMA=1.5
AI_MODEL_FOCAL_ALPHA=0.15
AI_MODEL_LABEL_DEADZONE_PNL=0
AI_MODEL_SEQUENCE_LENGTH=32
AI_MODEL_CONFIDENCE_THRESHOLD=0.68
AI_MODEL_DISABLE_FEATURE_GROUPS=strategy,time,topup,targetmovez
AI_MODEL_DISABLE_FEATURES=edgePct
```

```bash
cd functions && ./scripts/run-gru-train-and-backtest.sh
# or: npm run train:gru -- --i=1 --save && npm run backtest
```

FP sweep (lowest FP, not best TP/FP): `./scripts/run-gru-fp-sweep.sh`.

### vs prior promoted (`dbe5983e`, same env defaults)

| | `dbe5983e` (current) | `02d392c4` |
| --- | ---: | ---: |
| **TP/FP** | 14.4 | **31.8** |
| **FP** | 32 | **29** |
| **FN** | 1320 | **857** |
| **TP** | 461 | **922** |
| **Recall** | 25.9% | **51.8%** |
| **Precision** | 93.5% | **97.0%** |
| **AUC** | 0.687 | **0.826** |

Same hyperparameters; **checkpoint/seed variance** — new run is current `latest` per fresh train+backtest.

### vs FP-sweep pick (`c47ec6a6`, focal α=0.12)

| | `02d392c4` | `c47ec6a6` |
| --- | ---: | ---: |
| **FP** | 32 | **23** |
| **TP** | 461 | 442 |
| **Recall** | 25.9% | 24.8% |
| **AUC** | 0.687 | 0.661 |

### 10-run FP sweep (2026-05-31 ~15:11–15:29 ET)

All runs: real-only, same trunk as `run-gru-train-and-backtest.sh` unless noted. **Fair ranking:** `labelDeadzonePnl=0` and **≥2000** evaluated sequences (excludes deadzone tricks that drop eval count).

| # | Name | Model | FP | FN | Recall | AUC | Fair? |
| --: | --- | --- | --: | --: | ---: | ---: | --- |
| 1 | `fp_weight_4` | `89710f41` | 64 | 962 | 46.0% | 0.720 | yes |
| 2 | `fp_weight_5` | `fc77159f` | 33 | 1326 | 25.5% | 0.684 | yes |
| 3 | `label_deadzone_2` | `1e55bf1a` | 40 | 653 | 38.3% | 0.760 | no (~1337 seq) |
| 4 | `label_deadzone_5` | `dfd9844f` | **5** | 313 | 23.1% | 0.856 | **no (654 seq)** |
| 5 | `fp_weight_4_deadzone_2` | `d6c067c0` | 48 | 548 | 48.2% | 0.777 | no |
| 6 | `focal_alpha_0.10` | `d98044f1` | 28 | 1211 | 32.0% | 0.772 | yes |
| 7 | `focal_alpha_0.12` | `c47ec6a6` | **23** | 1339 | 24.8% | 0.661 | yes (lowest FP; superseded) |
| 8 | `enable_targetmovez` | `249c3744` | 42 | 1097 | 38.4% | 0.710 | yes |
| 9 | `class_weight_1.25` | `017d034a` | **8** | 1718 | **3.5%** | 0.611 | yes (unusable recall) |
| 10 | `dropout_0.30` | `149d0132` | 33 | 1066 | 40.1% | 0.756 | yes |

**Why `focal_alpha_0.12`:** Lowest FP on the full Firestore slice among fair runs. Not `label_deadzone_5` (5 FP on 654 sequences — not comparable). Not `class_weight_1.25` (8 FP but almost no predicted wins). `focal_alpha_0.10` was close (28 FP) but worse FP and only modestly better recall.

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
| 2026-05-31 15:55 | `2026-05-31-dbe5983e` | **Baseline** (re-promoted) | 0 | best TP/FP on fair backtests | **29** | 857 | 97.0% | 51.9% | 0.826 | `model-metrics-14-40.json` | `backtest-metrics-15-55.json` |
| 2026-05-31 15:53 | `2026-05-31-99c6f254` | Worse FP | 0 | `AI_MODEL_TRAIN_IN_BAND_ONLY=true` | **77** | 850 | 92.4% | 52.3% | 0.696 | `model-metrics-15-53.json` | `backtest-metrics-15-54.json` |
| 2026-05-31 15:38 | `2026-05-31-02d392c4` | Superseded | 0 | fresh train+backtest | **32** | 1320 | 93.5% | 25.9% | 0.687 | `model-metrics-15-38.json` | `backtest-metrics-15-39.json` |
| 2026-05-31 15:37 | `2026-05-31-dbe5983e` | Superseded | 0 | re-promoted for TP/FP | **29** | 857 | 97.0% | 51.8% | 0.826 | `model-metrics-14-40.json` | `backtest-metrics-15-37.json` |
| 2026-05-31 15:22 | `2026-05-31-c47ec6a6` | Superseded (FP sweep) | 0 | `FOCAL_ALPHA=0.12` | **23** | 1339 | 95.1% | 24.8% | 0.661 | `model-metrics-15-22.json` | `backtest-metrics-15-22.json` |
| 2026-05-31 15:11–15:29 | (sweep) | See sweep table | 0 | `./scripts/run-gru-fp-sweep.sh` | — | — | — | — | — | `.gru-fp-sweep-results.jsonl` | — |
| 2026-05-31 14:40 | `2026-05-31-dbe5983e` | — | 0 | `FOCAL_ALPHA=0.15` | **29** | 857 | 97.0% | 51.8% | 0.826 | `model-metrics-14-40.json` | `backtest-metrics-14-40.json` |
| 2026-05-31 14:37 | `2026-05-31-7237834f` | Superseded | 0 | real-only, `FOCAL_ALPHA=0.25` | **29** | 972 | 96.5% | 45.4% | 0.768 | `model-metrics-14-37.json` | `backtest-metrics-14-37.json` |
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
- **`FOCAL_ALPHA=0.12`:** FP sweep — **23 FP** but TP/FP **19.2** vs **31.8** for `dbe5983e`. Promoted briefly; reverted for TP/FP.
- **`FOCAL_ALPHA=0.15`:** **`dbe5983e`** — best fair **TP/FP**; **current `latest`** (re-promoted 2026-05-31).
- **`AI_MODEL_TRAIN_IN_BAND_ONLY`:** `99c6f254` — higher recall, **77 FP** (worse than `dbe5983e`).
- **`02d392c4`:** Standard train; superseded by `dbe5983e` on TP/FP and FP.
- **Label deadzone > 0:** Inflates precision / lowers FP by **excluding** borderline-P&L sequences from backtest — do not compare to full-slice FP.
- **`7237834f` vs `f3491000`:** Largely **seed/checkpoint variance**; superseded by `dbe5983e`.

---

## Confusion matrices (reference)

### Baseline `dbe5983e` @ 0.68

|  | Actual win | Actual loss |
| --- | --: | --: |
| **Pred win** | 924 | **29** |
| **Pred loss** | 857 | 272 |

### Prior `02d392c4` @ 0.68

|  | Actual win | Actual loss |
| --- | --: | --: |
| **Pred win** | 461 | **32** |
| **Pred loss** | 1320 | 269 |

### Prior baseline `7237834f` @ 0.68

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
# Baseline env + train + backtest (edit exports in script)
cd functions && ./scripts/run-gru-train-and-backtest.sh

# Or manual:
npm run train:gru -- --i=1 --save
npm run backtest
npm run backtest -- --oos
npm run backtest -- --threshold=0.72
```

Promoted model pointer: `bot/aiModel` in Firestore + `functions/latest-saved-model-metrics.json`.

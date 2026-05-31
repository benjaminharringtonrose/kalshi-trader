# GRU retraining experiments to reduce false positives

Actionable **retrain-required** ideas for cutting **pred-win / actual-loss** trades (false positives, FPs). Operational knobs (threshold-only, executor rules without retrain, enabling `blockInBandLosses`) live in [AI_FALSE_POSITIVE_ANALYSIS.md](./AI_FALSE_POSITIVE_ANALYSIS.md) § A and D — this doc does not repeat them.

For pipeline context see [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md) and [BACKTEST.md](./BACKTEST.md). For **strategic** improvements (objectives, walk-forward, feature parity, architecture), see [AI_MODEL_FUNDAMENTAL_IMPROVEMENTS.md](./AI_MODEL_FUNDAMENTAL_IMPROVEMENTS.md).

---

## Baseline to beat

See **[AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md)** for the **current baseline**, full run history, and confusion matrices.

As of the latest promoted save: **`2026-05-31-dbe5983e`** (real-only, `FOCAL_ALPHA=0.15`, **29 FP** @ 0.68, 51.8% recall). Prior: **`7237834f`** (same FP, lower recall), **`f3491000`** (65 FP).

Treat **FP count on `npm run backtest`** as the primary score; track **FN** so you do not only trade one error for another.

---

## How to run every experiment

1. Set env in `functions/.env` (or prefix the command). Keep **`AI_TRAINING_SYNTHETIC_JSONL=none`** unless the row explicitly tests synthetic.
2. Train and promote:

   ```bash
   cd functions && npm run train:gru -- --i=1 --save
   ```

3. Backtest the **persisted** artifact (same feature env as training):

   ```bash
   npm run backtest
   npm run backtest -- --oos
   npm run backtest -- --threshold=0.72
   ```

4. Record results in the **experiment log** at the bottom (model version, FP/FN, precision, recall, mean p on losses).

**Compare fairly:** same `AI_MODEL_CONFIDENCE_THRESHOLD` (default 0.68) unless the experiment is explicitly about checkpoint/threshold alignment. Use `--random --i=5` only when testing seed stability after a config wins once.

---

## Tier 1 — Data & labels (highest leverage)

### 1. Stay real-only; fix class imbalance

**Hypothesis:** Real bot history is ~**88% wins**. The model can minimize loss by rarely predicting win (val recall 0) while backtest FPs still occur on the trades it does call win.

**Tried (see run log):** `BALANCED_MINIBATCHES=true` → **failed** (0 pred wins @ 0.68). `LOSS_CLASS_WEIGHT_MULTIPLIER=1.5` → **worse FP** (133 vs 65).

**Try (one at a time):**

| Env | Suggested value | Notes |
| --- | --- | --- |
| `AI_MODEL_AUTO_CLASS_WEIGHT` | `true` (keep) + `AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER` | Try `2.0` only if 1.5 regresses; **keep at 1** for now |
| `AI_MODEL_FOCAL_ALPHA` | **`0.15` (baseline)** , `0.35` | **0.25 tried** — same FP as 0.15 but worse recall; see run log |
| `AI_MODEL_FOCAL_GAMMA` | `2.0` | Stronger down-weighting of easy examples |

**Do not retry:** `AI_MODEL_BALANCED_MINIBATCHES=true`.

**Success:** Lower **FP** than run-log baseline at similar or acceptable **FN**; update [AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md).

### 2. Label deadzone (drop coin-flip settlements)

**Hypothesis:** Near-zero P&L rows add noise; FPs often sit in coin-flip strike regimes.

```bash
AI_MODEL_LABEL_DEADZONE_PNL=2
```

Try `1`, `2`, `5` (dollars). Retrain; confirm `deadzoneExcludedCount` in `training-results/.../model-metrics-*.json`.

**Success:** FP ↓ without collapsing train sample count below ~1,200 sequences.

### 3. Backfill spot features, then retrain

**Hypothesis:** `entryRsi`, `entrySpotMomentumPct`, `nearStrikeFlag` are in the vector but **0 on old rows** — the model cannot learn spot-regime FPs from history.

**Before retrain:** Backfill on settled `trades` (script or one-off job) so training rows match live executor population.

**Then:** Retrain real-only with `spotentry` enabled (default unless `spotentry` is in `AI_MODEL_DISABLE_FEATURE_GROUPS`).

**Success:** FP ↓ on trades with non-zero spot features; run [analyze-fp-spot-context](../functions/src/scripts/analyze-fp-spot-context.ts) on a held-out period if needed.

### 4. Capped synthetic + real (only if real-only plateaus)

**Hypothesis:** More volume without 96% synthetic dominance.

```bash
AI_TRAINING_SYNTHETIC_JSONL=ml-datasets/synthetic-settled.jsonl
AI_TRAINING_SYNTHETIC_MAX_ROWS=2000
```

Use **first N rows** in file order (`training-data.ts` slices from the start). Prefer **≤ real count** (e.g. 1,700) so synthetic does not swamp live economics.

**Success:** FP ≤ real-only baseline **and** recall ≥ real-only baseline. If FP rises, abandon synthetic merge.

---

## Tier 2 — Checkpoint & loss objective (retrain, no new features)

### 5. Increase FP weight in epoch selection

Checkpoint already uses `valFnPnlWeightedCost` / `valFpFnWeightedLoss` (see `pickBestRun` in `scripts/train-gru.ts`).

```bash
AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=3
```

Try `3`, `4`. Pairs with focal/class-weight tweaks.

**Success:** FP ↓ vs baseline; check `checkpointSelectionEpoch` and promoted `valFpFnWeightedLoss` in metrics JSON.

### 6. FP-focused hyperparameter grid

Existing script (class-weight multiplier × focal alpha):

```bash
cd functions && bash scripts/run-fp-focus-gru-grid.sh
# single combo:
cd functions && bash scripts/run-fp-focus-gru-grid.sh 1.5 0.2
```

Each run is full `train:gru` (default 5 iterations unless you pass `--i=1` by editing the script or running env manually). For a disciplined sweep, patch the script to append `-- --i=1 --save` or run combos manually with `AI_TRAINING_SYNTHETIC_JSONL=none`.

**Success:** Pick combo with lowest backtest **FP** among variants.

### 7. Shorter sequence length (small-N regularization)

**Hypothesis:** `sequenceLength=32` on ~1,7k trades may overfit sequence noise.

```bash
AI_MODEL_SEQUENCE_LENGTH=16
```

Try `12`, `16`, `24`. Fewer parameters per example; more sequences from the same trade count.

**Success:** FP ↓ or similar FP with better recall.

### 8. Stronger dropout / smaller trunk

```bash
AI_MODEL_DROPOUT_RATE=0.35
AI_MODEL_GRU_UNITS=24
AI_MODEL_DENSE_UNITS=16
```

**Success:** Less overconfidence (lower max calibrated p on backtest histogram); FP ↓.

---

## Tier 3 — Features (retrain after code + backfill)

Add features via [.cursor/skills/add-ai-feature/SKILL.md](../.cursor/skills/add-ai-feature/SKILL.md). Each requires **persist on `TradeRecord`/`Signal`**, **backfill**, then retrain.

| Feature | Why it targets FPs |
| --- | --- |
| `entryVolumeTrend` | Weak participation before loss (XRP FP cohort) |
| `entryAtrPct` | Regime scale for near-strike coin flips |
| `entryEmaCrossAligned` | Spot trend vs side |
| `spotKalshiTrendDivergence` | High Kalshi trend + opposing spot momentum |

### 9. Enable `targetmovez` group

Remove `targetmovez` from disable list:

```bash
AI_MODEL_DISABLE_FEATURE_GROUPS=strategy,time,topup
```

Adds **`targetMoveZ`** (time-normalized strike distance). Ablation doc noted mixed results — still worth one real-only run.

### 10. Feature ablation on real-only

After a stable real-only baseline:

```bash
AI_TRAINING_SYNTHETIC_JSONL=none npm run train:ablation
```

Rank by **`valFpFnWeightedLoss`** (lower better), then confirm top disables on **`npm run backtest`**. Ablation is many runs (~45); use for screening, not daily iteration.

### 11. Re-enable `edgePct` for one run

Current default disables `edgePct`. FPs had **decent edge** — edge alone will not fix FPs, but the model may need it for calibration:

```bash
AI_MODEL_DISABLE_FEATURES=
```

**Success:** Only keep if backtest FP ↓ or mean loss p ↓.

---

## Tier 4 — Training procedure

### 12. Multi-seed stability

```bash
AI_TRAINING_SYNTHETIC_JSONL=none npm run train:gru -- --random --i=5 --save
```

Compare **backtest FP** across seeds for the winning Tier 1–2 config. Do not promote a one-off lucky seed.

### 13. Align checkpoint threshold with live gate

Training sweep reports `recommendedValThreshold` on a **small in-band val slice** (often ≠ 0.68). For FP work:

- Retrain with fixed `AI_MODEL_CONFIDENCE_THRESHOLD=0.68` (checkpoint objective uses this).
- After train, sweep in backtest: `--threshold=0.60` … `0.80`.

Optional code change (future): store **multiple** threshold metrics in trainer for the live 0.68 gate — not required for manual sweeps.

### 14. OOS backtest before promote

```bash
npm run backtest -- --oos
```

Ensures the **last 25%** of sequences (time-ordered) is not driving a lucky full-history FP.

---

## Tier 5 — Avoid or deprioritize (retrain)

| Experiment | Why deprioritize |
| --- | --- |
| Full synthetic JSONL (~37k rows) | Worse real FP than real-only in recent runs |
| Only raising `AI_MODEL_CONFIDENCE_THRESHOLD` in env | No retrain; do via backtest sweep first — listed in other doc |
| `twoHeadEnabled` without risk-head gating | Win head still gates; extra complexity |
| More epochs only | Epoch 6 vs 29 across runs — more epochs ≠ fewer FPs |

---

## Suggested order (4–6 runs)

1. **Real-only + balanced minibatches** (`AI_MODEL_BALANCED_MINIBATCHES=true`)
2. **Real-only + `AI_MODEL_LABEL_DEADZONE_PNL=2`**
3. **Real-only + `AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=3`**
4. **Backfill spot fields → retrain** (if not already on most rows)
5. **`AI_MODEL_SEQUENCE_LENGTH=16`** on best config from 1–3
6. **Add one new spot feature** (`entryVolumeTrend` or `spotKalshiTrendDivergence`) + backfill

After each: `npm run backtest` @ 0.68, log FP/FN, only `--save` if FP improves or FP flat with recall ↑.

---

## Experiment log

Maintained in **[AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md)** — update that file after each train/backtest pair.

---

## Related files

| Area | Path |
| --- | --- |
| Training entry | `functions/src/scripts/train-gru.ts` |
| Data merge | `functions/src/ml/training-data.ts` |
| Features | `functions/src/ml/gru-features.ts` |
| Checkpoint / metrics | `functions/src/ml/gru-trainer.ts` |
| Backtest | `functions/src/scripts/backtest-gru.ts` |
| FP spot analysis | `functions/src/scripts/analyze-fp-spot-context.ts` |
| FP train grid | `functions/scripts/run-fp-focus-gru-grid.sh` |
| FP backtest pair | `functions/scripts/run-fp-focus-backtest-pair.sh` |

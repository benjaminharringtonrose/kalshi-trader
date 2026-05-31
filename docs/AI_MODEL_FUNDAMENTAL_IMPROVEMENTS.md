# Fundamental improvements for the GRU trade-outcome model

Strategic ideas to make the AI gate **rank and calibrate losses better** on real bot history—not another hyperparameter grid. Tactical retrain experiments stay in [AI_FP_RETRAINING_EXPERIMENTS.md](./AI_FP_RETRAINING_EXPERIMENTS.md); run history in [AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md).

**Context:** The model predicts **P(settlement P&L > 0)** from a sequence of past trade feature vectors plus the **current** candidate entry ([AI_TRADE_OUTCOME_AND_STRIKE.md](./AI_TRADE_OUTCOME_AND_STRIKE.md)). Live gating (when enabled) blocks in-band entries labeled **loss** at `confidenceThreshold` ([AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md)). False positives are structurally tied to **near-strike coin-flip regimes** and **spot microstructure the vector often does not carry** ([AI_FALSE_POSITIVE_ANALYSIS.md](./AI_FALSE_POSITIVE_ANALYSIS.md)).

---

## What “better” should mean

| Goal | Metric / criterion |
| --- | --- |
| **Primary (gate)** | Fewer **in-band false positives** (pred win, actual loss) at the live band + threshold, without zeroing predicted wins |
| **Secondary** | Higher **TP/FP** or lower **$ lost on blocked would-be wins** (FN cost) on full Firestore backtest |
| **Not sufficient alone** | Val `valAuc`, val loss, or FP on a shrunk eval set (deadzone / fewer sequences) |

Empirically, **same env + different seed** moved backtest from **922 TP / 29 FP** to **461 TP / 32 FP** (`dbe5983e` vs `02d392c4`). That variance is a signal: the current setup is **data-limited and objective-misaligned**, not fine-tunable by focal α alone.

---

## 1. Align the learning problem with the gate (highest leverage)

### 1.1 Train on the same population the gate sees

**Implemented:** `AI_MODEL_TRAIN_IN_BAND_ONLY=true` (see `buildSequenceDataset` in `gru-features.ts`).

- Keeps only training sequences whose **label trade** had entry probability in **[`confidenceLowerBound`, `confidenceUpperBound`]** (default 0.45–0.95).
- Historical trades rarely store `aiPredWinProb`; the trainer **replays** entry `p` from the **latest persisted GRU** using training-parity sequences (`gru-entry-prob-replay.ts`).
- Backtest still evaluates the **full** Firestore slice (unchanged).

**2026-05-31 experiment (`99c6f254` vs prior `02d392c4` @ 0.68, full ~2082 seq):**

| | In-band train | Prior baseline |
| --- | ---: | ---: |
| TP | **931** | 461 |
| FP | **77** | **32** |
| FN | **850** | 1320 |
| Recall | **52.3%** | 25.9% |
| Precision | 92.4% | **93.5%** |
| AUC | 0.696 | 0.687 |

**Verdict:** In-band training **improved recall / TP** but **worse FP** (2.4×) vs the last standard baseline—not a win on FP-focused gating. Versus best archived `dbe5983e` (922 TP / 29 FP), FP is still much higher.

```bash
cd functions && AI_MODEL_TRAIN_IN_BAND_ONLY=true npm run train:gru -- --i=1 --save && npm run backtest
```

Today, every settled trade with \|P&L\| above deadzone becomes a sequence label when the flag is off. The live gate only affects entries with **p in band** and only blocks when `blockInBandLosses` is on.

### 1.2 Change the label when the business question is “block this entry”

**Implemented:** `AI_MODEL_LABEL_MODE=block_entry` (`gru-labels.ts`).

- Default `settlement_pnl`: y = P&L &gt; 0 (unchanged).
- `block_entry`: y = 0 on settlement losses; on **profitable** trades, y = 0 when **near strike** (≤ `AI_MODEL_BLOCK_LABEL_NEAR_STRIKE_PCT`, default 0.25%) **and** structural risk (YES RSI ≥ `AI_MODEL_BLOCK_LABEL_RSI_EXHAUSTION` default 70, adverse side-aligned spot momentum, or high Kalshi trend + negative spot mom).

Backtest still scores **actual settlement P&L**; only training labels change.

**2026-05-31 experiment (`30aa54b0` vs `dbe5983e` @ 0.68):**

| | `block_entry` | `dbe5983e` (kept) |
| --- | ---: | ---: |
| TP | 698 | **924** |
| FP | **26** | 29 |
| FN | 1083 | **857** |
| Recall | 39.2% | **51.9%** |
| Precision | 96.4% | **97.0%** |
| AUC | 0.838 | 0.826 |
| TP/FP | 26.8 | **31.9** |

102 profitable trades relabeled as hard negatives. **Verdict:** Slightly fewer FPs (−3) but **much worse recall/FN/TP/TP-FP** — reverted `latest` to `dbe5983e`.

```bash
cd functions && AI_MODEL_LABEL_MODE=block_entry npm run train:gru -- --i=1 --save && npm run backtest
```

Binary **P&L > 0** mixes execution, fees, sizing, strike resolution wording, and luck. Further ideas: loss-severity weighting, auxiliary heads, counterfactual skip labels (not yet implemented).

### 1.3 Optimize checkpoint selection for backtest gate metrics

Checkpointing uses **validation PR-AUC on the loss class**, then FN P&L cost, then `val_loss` on a **~25% time tail** (~400 sequences). That routinely picks **early epochs** with poor ranking on the **full** Firestore backtest (e.g. val AUC ~0.45 while backtest AUC ~0.82 on another seed).

**Suggestion:**

- **Walk-forward folds:** rolling train/val by month; pick hyperparameters/epoch on **aggregated backtest** confusion, not a single split.  
- **Direct objective:** on each epoch, score val with the **same threshold and band** as live; minimize `FP * w_fp + FN_cost * w_fn` (weights from business).  
- **Stability:** require **N consecutive seeds** (e.g. 3 fixed seeds) to beat incumbent before promoting.

This is a code/training-loop change with more impact than another focal-γ sweep.

---

## 2. Fix train/serve information gap (features)

Documented in [AI_FALSE_POSITIVE_ANALYSIS.md](./AI_FALSE_POSITIVE_ANALYSIS.md): the **strategy** uses Coinbase RSI, volume trend, EMA cross at entry; many **historical** rows have `entryRsi`, `entrySpotMomentumPct`, `nearStrikeFlag` **zero** in Firestore.

**Without backfill, retraining cannot learn spot-regime FPs.**

**Implemented (trading engine):** each `full-cycle` load uses `loadCycleTradesBundle` (risk-window trades + GRU tail in **one parallel Firestore burst**) and `maybeBackfillSpotEntryFieldsOnCycleTrades` — Coinbase candles at `createdAt`, in-memory patch, **one** `updateTradesBatch` (no re-read). New entries already persist spot fields from the executor.

| Env | Default |
| --- | --- |
| `AI_SPOT_ENTRY_CYCLE_BACKFILL` | `true` (requires `coinbase.enabled` + `aiModel.enabled` path) |
| `AI_SPOT_ENTRY_CYCLE_BACKFILL_MAX_FETCHES` | `48` deduped product+minute candle requests per cycle |

Code: [`trade-spot-entry-enrichment.ts`](../functions/src/bot/cycle/trade-spot-entry-enrichment.ts), [`cycle-shared.ts`](../functions/src/bot/cycle/cycle-shared.ts) (`loadCycleTradesWithAiContext`).

| Action | Why it matters |
| --- | --- |
| **Cycle backfill** (above) | Training + inference see non-zero spot features without N+1 Firestore reads |
| **Offline bulk backfill** | `cd functions && npm run backfill:spot-entry` — all non-external bot trades missing any of the three fields. Defaults: `--concurrency=2`, `--pace-ms=200` (Coinbase rate limits). Flags: `--dry-run`, `--limit=N`, `--chunk-size=100`, `--settled-only`. Script: [`backfill-spot-entry-fields.ts`](../functions/src/scripts/backfill-spot-entry-fields.ts). |
| **Verify parity** | Same fields in `buildTradeFeatureVector` vs `buildSignalFeatureVector` |
| **Persist full entry snapshot on every trade** | Avoid future gaps (volume/ATR/EMA still strategy-only today) |

Inference already builds the **current** step from the live signal ([`gru-inference.ts`](../functions/src/ml/gru-inference.ts)); the weak link was **historical timesteps** in the sequence — the cycle backfill addresses the tail used for GRU prior steps.

---

## 3. Respect data scale: small-N sequence models are fragile

Rough scale today: **~1,700 settled trades** → **~1,300 training sequences** (length 32). A GRU + dense head has enough capacity to **memorize** idiosyncrasies and **vary wildly by seed**.

### 3.1 Simpler models as serious contenders

For tabular entry features + short history, **gradient boosting** (LightGBM / XGBoost) or a **logistic model on the current step** plus hand-crafted rolling stats (last-k win rate, last-k mean edge, market one-hot) often **beat small RNNs** on datasets this size.

**Suggestion:** Train a **tabular baseline** on the same labels and backtest harness. If it matches or beats the GRU, use it for gating or as an ensemble member.

### 3.2 Architecture changes if staying recurrent

| Idea | Rationale |
| --- | --- |
| **Attention over timesteps** | Last step matters most; GRU final state dilutes current entry |
| **Current-step MLP + sequence summary** | Explicit dual path: “this entry” + “recent history” |
| **Per-market or per-asset embeddings** | XRP-heavy FPs may need asset-specific bias |
| **Shorter `sequenceLength` (8–16)** | Less noise from unrelated old trades; test with walk-forward, not one backtest |
| **`twoHeadEnabled`** | Second head for loss severity / “block score”; wire into gate instead of win prob only |

### 3.3 Regularization and reproducibility

- **Fixed seeds** for production trains (`train:gru -- --random` only for stability studies).  
- **Smaller trunk** when val/backtest gap is large (fewer GRU units, higher dropout).  
- **Early stopping on gate metric**, not val loss alone.

---

## 4. Labels and class balance (without breaking recall)

~**88%** historical win rate makes “predict loss” hard. Tried and failed: `BALANCED_MINIBATCHES=true` (no pred wins @ 0.68). Aggressive class weights hurt FP or recall.

**Better directions:**

| Approach | Notes |
| --- | --- |
| **Focal loss + moderate weights** | Keep; tune on **gate metric**, not val accuracy |
| **Label deadzone on \|pnl\| &lt; $X** | Reduces noise; **do not** use deadzone in backtest comparison unless eval set is held constant |
| **Separate calibration set** | Fit temperature on held-out month, not first half of tiny val |
| **Threshold per objective** | `recommendedValThreshold` from training often **0.75+** while env default is **0.78** and run-log FP baselines use **0.68** backtest—align or learn threshold on backtest FP/FN tradeoff |

---

## 5. Synthetic data: only with execution parity

Synthetic JSONL **inflated train N** but **worse Firestore FP** in archived runs ([AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md)). Default synthetic labels use a **declared** entry rule, not live IOC fills, fees, and top-ups.

**Use synthetic only if:**

- Features and label pipeline match `buildTradeFeatureVector` / settlement P&L logic, and  
- You validate on **real-only backtest** after merge, and  
- Optional: **pre-train** on synthetic, **fine-tune** on real with frozen trunk or low LR.

Otherwise prefer **more real history** (longer bot runtime, import only non-external trades) over synthetic volume.

---

## 6. System design: model + rules + shadow period

### 6.1 Hybrid gate (model + structure)

Hard guards from FP analysis (cheap, interpretable):

- Skip or down-rank **near strike** (e.g. \|directionalSpotVsStrikePct\| &lt; threshold).  
- YES entries with **RSI &gt; exhaustion** cap (strategy already has caps; AI should see the same RSI).  
- **Spot vs Kalshi trend divergence** flag as input *and* optional rule.

ML should handle **residual** risk after strategy gates, not rediscover them from Kalshi-only features.

### 6.2 Two-stage decision

1. **Ranker:** score “expected loss severity” or `1 - p(win)` (optimize PR-AUC on losses—already partially done in training).  
2. **Calibrator + threshold:** choose cutoff on **backtest** in-band FP/FN, not val accuracy.

Decouple **position sizing** (`aiDecisionMultiplier`) from **block** until the block head is validated.

### 6.3 Shadow deployment

Before `blockInBandLosses=true` for live capital:

- Log **would-block** on every entry for a week.  
- Compare to realized P&L and to current **no-block** baseline.  
- Promote only if **$ saved on FPs &gt; $ lost on extra FNs** in that shadow window.

---

## 7. Evaluation discipline (so improvements are real)

1. **Fair backtest:** `labelDeadzonePnl=0`, ≥2000 sequences, same threshold as live.  
2. **Report:** FP, FN, TP, precision, recall, **TP/FP**, **$ FN cost**, **$ FP cost** (sum \|pnl\| on mistakes).  
3. **OOS time slice:** `npm run backtest -- --oos` on most recent month.  
4. **Seed bundle:** 3–5 seeds per config; promote only if median FP improves.  
5. **Do not promote** on val metrics alone when they disagree with full backtest (seen repeatedly).

---

## 8. Suggested roadmap (ordered)

| Phase | Work | Expected impact |
| --- | --- | --- |
| **A** | Backfill + persist entry spot features; verify train/inference parity | Model *can* learn FP regimes |
| **B** | Walk-forward + checkpoint on gate FP/FN (or TP/FP floor) | Stable, comparable training |
| **C** | Tabular baseline vs GRU on same labels | May replace or ensemble |
| **D** | Filter/reweight training to in-band population; auxiliary near-strike loss | Aligns task with gate |
| **E** | Shadow logging → enable `blockInBandLosses` with tuned threshold | Safe production use |
| **F** | Attention / two-head / pretrain-finetune synthetic | Incremental after A–E |

---

## 9. What is unlikely to help much alone

- More focal / fp_weight grids without A–B above (diminishing returns; high seed variance).  
- Label deadzone **only** to improve backtest FP without fixing eval fairness.  
- Full synthetic mix without execution parity.  
- Raising threshold to 0.72+ without retraining (operational knob—see [AI_FALSE_POSITIVE_ANALYSIS.md](./AI_FALSE_POSITIVE_ANALYSIS.md)—but cuts TP sharply).  
- Larger GRU on ~1.3k sequences without more informative features.

---

## Related docs

| Doc | Use for |
| --- | --- |
| [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md) | Pipeline, checkpoint order, gating |
| [AI_FP_RETRAINING_EXPERIMENTS.md](./AI_FP_RETRAINING_EXPERIMENTS.md) | Env-var experiments |
| [AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md) | Baselines and confusion tables |
| [BACKTEST.md](./BACKTEST.md) | CLI, OOS, archives |
| [AI_FALSE_POSITIVE_ANALYSIS.md](./AI_FALSE_POSITIVE_ANALYSIS.md) | Spot/strike FP mechanics |

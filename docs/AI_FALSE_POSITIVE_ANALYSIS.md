# AI false positives: market context and improvement options

Analysis of **predicted-win false positives** (AI labeled win at the decision threshold, trade settled at a loss) on real bot trades, with Coinbase 1m spot context at entry. Complements [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md) and [AI_TRADE_OUTCOME_AND_STRIKE.md](./AI_TRADE_OUTCOME_AND_STRIKE.md).

> **Note (2026-06-07):** Live gating is **threshold-only** (`p >= threshold` = win). The cohort tables below were captured when the dashboard also used lower/upper confidence bounds; “in-band” there meant trades inside that band. Today the same failure mode is **pred win @ threshold → actual loss** (false positives).

**Reproduce spot context at entry:**

```bash
cd functions && npm run build && node lib/scripts/analyze-fp-spot-context.js
```

Requires `GOOGLE_APPLICATION_CREDENTIALS` (or service account), Firestore trades, and `COINBASE_API_KEY` / `COINBASE_API_SECRET` in `functions/.env`.

---

## Executive summary

The model is not failing on obviously low-edge trades. False positives look like **normal strategy entries** (high Kalshi trend, decent edge, **~92% AI confidence**). What separates many losses is **spot microstructure** that was missing or zero on **historical** sequence steps:

1. **Trading too close to strike** (coin-flip zone before 15m expiry)
2. **YES entries while spot RSI is elevated** (e.g. RSI 72 on DOGE, 70 on SOL/XRP)
3. **Kalshi trend vs spot momentum mismatch** (strong implied trend, flat or negative Coinbase move)
4. **XRP concentration** (5/11 FPs in one cohort)
5. **Time clustering** (several losses at the same clock times across assets)

The strategy **already** uses RSI, volume trend, and EMA cross at entry (`ev-directional.ts`, `SpotSnapshot` in `coinbase-service.ts`). The GRU ingests **`entryRsi`** and **`entrySpotMomentumPct`** via **`spotentry`**, and **`entryVolumeTrend`**, **`entryAtrPct`**, **`entryEmaCrossAligned`** via **`spotentry2`** (all on by default). Gaps remain when Firestore rows still have **zeros** for those fields—fix with cycle backfill and `npm run backfill:spot-entry` before retraining (see [WORKFLOW.md](./WORKFLOW.md) and [AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md)).

---

## Cohort studied (dashboard snapshot)

Example cohort (historical dashboard snapshot; **pre–threshold-only** band semantics):

| Metric | Value |
| --- | --- |
| Total settled losses (all) | 206 (−$4,637.68) |
| Losses with AI score | 15 (−$300.47) |
| Pred-win losses @ threshold | −$217.93 |
| **False positives (pred win, actual loss)** | **11** (−$217.93 = **100%** of pred-win losses in that window) |
| Avg AI p on losses / on FPs | 93.2% / 92.1% |
| Skipped wins (pred loss) | 0 |
| Other scored losses | 4 (−$82.54) |

Confusion matrix (pred-win cohort only) at threshold ~0.68:

|  | Actual win | Actual loss |
| --- | ---: | ---: |
| **Pred win** | 73 | **11** |
| **Pred loss** | 0 | 0 |

All trades in this cohort were labeled **win**; nothing scored below threshold. Mitigation requires **better features**, **calibration**, and/or a **higher threshold**—not band tuning (removed 2026-06-07).

---

## Coinbase context at entry (FP vs TP)

Compared **11 false positives** to a sample of **33 predicted-win true positives** using 20×1m Coinbase candles ending at `createdAt`.

| Metric | False positives | True positives (sample) | Read |
| --- | ---: | ---: | --- |
| Avg AI p | 92.1% | 92.6% | Separates poorly at current threshold |
| Avg edge | 6.5pp | 5.8pp | FPs are not low-edge |
| Avg spot vs strike | +0.19% | +0.07% | FPs slightly farther on average |
| **Within 0.25% of strike** | **55%** | 39% | **Main structural flag** |
| Avg RSI (14, 1m) | 58.5 | 57.3 | Similar means |
| RSI > 70 (YES-style) | 18% | 27% | Not the whole story |
| Avg volume trend (3m/3m) | 1.99 | 1.62 | FPs often *higher* volume |
| Volume trend < 0.6 | 9% | 15% | Weak volume: one XRP FP |
| Avg ATR% (ATR/spot) | 0.11% | 0.13% | Similar short-term vol |
| Avg spot momentum (20×1m) | +0.12% | +0.17% | Sign and divergence matter |
| EMA5 > EMA9 | 82% | 67% | FPs *more* bullish micro-trend |
| Top-up | 9% | 3% | Minor |

**Takeaway:** FPs are often **near strike + strong Kalshi trend + acceptable Coinbase tape**, then **revert before settlement**.

---

## False-positive trade flags (worst first)

| Trade | P&L | AI p | Notable flags |
| --- | ---: | ---: | --- |
| ETH NO | −$44.77 | 94% | Spot below strike (−0.29%), negative spot mom (−0.36%), trend dn=1.0 |
| BTC YES | −$28.91 | 91% | Near strike (+0.21%), tiny Kalshi displacement (0.02) |
| XRP YES | −$26.56 | 91% | **Negative spot mom** (−0.46%) vs YES / trend up=1.0 — divergence |
| DOGE YES | −$24.22 | 92% | **RSI 72**, elevated volume trend |
| BTC NO | −$22.43 | 85% | Near strike, large negative displacement (−0.40) |
| DOGE YES (top-up) | −$16.66 | 94% | **RSI 72**, weaker volume trend (0.82) |
| XRP YES | −$16.48 | 92% | Near strike, **weak volume** (0.27) |
| XRP YES | −$10.29 | 94% | Near strike, volume spike (5.22) — possible churn |
| XRP YES | −$10.29 | 93% | Near strike, RSI 70 |
| SOL YES | −$9.16 | 94% | RSI 70 |
| XRP YES | −$8.16 | 93% | Near strike |

---

## Root causes

### 1. Feature gap: strategy sees more spot context than older training rows

At entry the bot computes **RSI, volumeTrend, ATR, EMA cross, spot momentum** (`functions/src/services/coinbase-service.ts`). Gates use them in `ev-directional.ts` (e.g. `MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY` default 78, `MOMENTUM_VOLUME_MIN_TREND_FOR_ENTRY` default 0.6, `MOMENTUM_EMA_CROSS_CONFIRM_ENABLED`).

The GRU vector (`functions/src/gru/training/features.ts`) combines Kalshi-centric inputs with **`spotentry`** (`entryRsi`, `entrySpotMomentumPct`) and **`spotentry2`** (`entryVolumeTrend`, `entryAtrPct`, `entryEmaCrossAligned`) when those groups are enabled. Historical trades without backfilled spot fields still train/infer as **0**, which recreates blind spots until backfill completes.

### 2. Near-strike “high confidence trap”

A large share of FPs were within **0.25%** of strike. With ~10 minutes to close on 15m crypto markets, small spot moves flip settlement. `directionalSpotVsStrikePct` is in the model, but without RSI/momentum/volume the model still assigns **90%+** win probability.

### 3. Trend exhaustion on YES

Several FPs had **trendUpStrength = 1.0** (max Kalshi trend) but spot RSI **70–72** on YES or **negative spot momentum** on YES. Strategy RSI cap (78) did not block RSI 72; AI never saw RSI.

### 4. Asset and session clustering

- **XRP**: 5/11 losses in one cohort — possible over-confidence on “XRP + high trend”
- **5/14 8:45 PM ET**: two DOGE YES FPs — shared window
- **5/13 11:30 PM ET**: ETH + BTC NO — macro move against both

### 5. Compressed probabilities

Pred-win scores cluster in **0.90+**; threshold **0.68** does not reject losing trades. Needs **calibration**, **complete spot backfill**, and/or **higher threshold**.

---

## Recommended actions

### A. Operational (no retrain)

1. **Raise decision threshold** (e.g. 0.72–0.75) using Analysis → **Threshold sweep** (Trust P&L).
2. **Tighten strategy RSI for 15m YES** — e.g. `MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY` **70–72** (would have blocked several FPs at RSI 70–72).
3. **Near-strike AI veto**: if `|entrySpotVsStrikePct| ≤ 0.25` and AI would take, require aligned spot momentum or stricter RSI.
4. Align live **`aiModelConfidenceThreshold`** with training **`recommendedValThreshold`** when they diverge.

### B. Model features

**In production (default on):**

| Group | Features |
| --- | --- |
| `spotentry` | `entryRsi`, `entrySpotMomentumPct` |
| `spotentry2` | `entryVolumeTrend`, `entryAtrPct`, `entryEmaCrossAligned` |

Persisted on new trades from the executor; backfill historical rows before expecting train/backtest lift.

**Still candidates** (see `.cursor/skills/add-ai-feature/SKILL.md`):

| Feature | Rationale |
| --- | --- |
| `spotKalshiTrendDivergence` | High Kalshi trend vs opposite spot mom |

### C. Training / selection

1. `AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=3` (default) — checkpoint favors fewer costly FPs; sweep 4–5 via `npm run train:gru:tune:bounded` ([WORKFLOW.md](./WORKFLOW.md)).
2. Retrain with `AI_TRAINING_SYNTHETIC_JSONL=none` (real-only baseline).
3. Report precision at **0.75** as well as **0.68** (`npm run backtest -- --threshold=…`); env default threshold is **0.78**.
4. Optional per-asset stricter thresholds (e.g. XRP).

### D. Gate parity

For borderline spot (near strike, RSI 68–78, weak volume): require **higher `aiPredWinProb`** (e.g. 0.80) before allowing entry, or enable **Block predicted losses** with a higher dashboard threshold.

### E. Analytics

The Analysis tab **Loss analysis** section surfaces FP counts, buckets, and a false-positive table. Extend with persisted RSI / volume / near-strike when those fields exist on trades.

---

## What probably will not help alone

| Idea | Why |
| --- | --- |
| More synthetic history only | Labels ≠ live IOC fills and fees |
| Only raising a legacy upper confidence bound | FPs already 85–94%; bounds removed 2026-06-07 — use threshold / calibration instead |
| Disabling conviction / trend features | Hides part of the failure mode |
| Strike-only classifier only | Complementary; does not fix P&L FPs without execution context |

---

## Implemented mitigations

| Change | Status | Notes |
| --- | --- | --- |
| RSI cap **72** for 15m crypto YES | **Live** | `MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY_15M_YES` (default 72). |
| GRU spot entry features (`spotentry` + `spotentry2`) | **Live** | RSI, momentum, volume, ATR, EMA cross in vector when persisted. |
| Spot entry **cycle backfill** | **Live** | `AI_SPOT_ENTRY_CYCLE_BACKFILL` (default true) — [`trade-spot-entry-enrichment.ts`](../functions/src/bot/cycle/trade-spot-entry-enrichment.ts). |
| Spot entry **offline backfill** | **Script** | `npm run backfill:spot-entry` — run before retrain for full-history lift. |
| Real-only training baseline | **Default** | `AI_TRAINING_SYNTHETIC_JSONL=none`; promoted **`dbe5983e`** — 29 FP / 924 TP @ 0.68 ([AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md)). |
| `AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=3` | **Default** | Checkpoint objective; see `run-gru-train-and-backtest.sh`. |

## Suggested experiment order (remaining)

1. Finish `backfill:spot-entry`, retrain with `run-gru-train-and-backtest.sh`, compare FP @ 0.68.
2. Threshold sweep (`npm run backtest -- --sweep`) → pick live threshold vs default 0.78.
3. Re-check Analysis **Loss analysis** after backfilled spot features propagate.

---

## Related code

| Area | Path |
| --- | --- |
| GRU features | `functions/src/gru/training/features.ts` |
| Inference / gate | `functions/src/gru/models/inference.ts`, `functions/src/gru/evaluation/ai-gate.ts`, `functions/src/bot/trade/executor.ts` |
| Spot snapshot | `functions/src/services/coinbase-service.ts`, `functions/src/types/snapshots.ts` |
| Strategy gates (RSI, volume, EMA) | `functions/src/bot/strategies/ev-directional.ts` |
| FP spot context script | `functions/src/scripts/analyze-fp-spot-context.ts` |
| RSI 15m YES block measurement | `functions/src/scripts/measure-rsi-15m-yes-blocks.ts` |
| RSI helpers | `functions/src/utils/rsi-entry.ts` |
| Analysis UI (loss section) | `app/components/analytics/AiLossAnalysisSection.tsx` |

---

## Bottom line

False positives are mostly **good-looking Kalshi momentum entries in a dangerous spot regime** (near strike, sometimes overbought or divergent on Coinbase). The model still approves many when **historical sequences lack backfilled spot fields** (zeros in the vector). **Backfill + retrain**, then **stricter threshold / RSI gates**, is the most direct path to fewer pred-win → actual-loss trades.

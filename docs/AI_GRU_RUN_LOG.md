# AI GRU run log

Chronological record of GRU training + backtest promotions. **Always log all three backtest slices** before promoting:

```bash
cd functions && ./scripts/run-gru-promotion-backtests.sh
# 1) --threshold=0.68  (run-log convention; compare to archived baselines)
# 2) env default 0.78
# 3) --oos --threshold=0.68
```

## Primary promotion metric

- **TP / FP @ threshold 0.68** on full Firestore backtest (~2000+ sequences)
- Guardrails: **FP ≤ 35**, **recall ≥ 40%**, `labelDeadzonePnl=0`
- Secondary: OOS month tail, dollar FN/FP cost on shadow window

## Seed bundle (required before `--save` promotion)

```bash
cd functions
npm run verify:spot-entry          # after backfill:spot-entry
TRAIN_ITERATIONS=10 npm run train:gru:seed-bundle
# eval-gru-seed-sweep @ 0.68, max_fp=35; promotes best TP within cap
```

## Head-to-head compare

```bash
cd functions
RESTORE_WINNER=2026-06-02-bbd7ba53 npm run backtest:ab -- \
  2026-05-31-f69a03d3 2026-06-02-bbd7ba53
```

**Feature-schema note:** Models trained before `spotentry2` + `targetmovez` defaults cannot be replayed fairly on the current backtest env. Archived `dbe5983e` metrics (924/29) used the old schema; re-backtest today yields **198/16** @ 0.68 — not comparable to the log row without matching `AI_MODEL_DISABLE_FEATURE_GROUPS`.

## Incumbent baseline

| modelVersion | TP @ 0.68 | FP @ 0.68 | ~Recall | Notes |
| --- | ---: | ---: | ---: | --- |
| `2026-05-31-dbe5983e` | 924 | 29 | ~52% | **Archived** (old feature schema); replay today → 198/16 |
| `2026-05-31-2cebf7ad` | 997 | 32 | 55.9% | Seed bundle winner (FP≤35 strict cap) |
| `2026-05-31-f69a03d3` | 1203 | 39 | 67.4% | **Superseded** 2026-06-02 (+4 FP over cap vs 2cebf7ad) |
| **`2026-06-02-bbd7ba53`** | **1296** | **48** | **65.1%** | **Active** (seq=64 seed bundle; +93 TP / +9 FP vs `f69a03d3`; OOS weak) |

## Run entries

| Date | modelVersion | Backfill | TP@0.68 | FP@0.68 | TP@0.78 | OOS TP/FP@0.68 | Notes |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| 2026-06-02 | **`bbd7ba53`** | spot cycle | **1296** | **48** | 1009/30 | 351/40 | **Promoted** via `train:gru:seed-bundle` + sweep (MAX_FP=50). `AI_MODEL_SEQUENCE_LENGTH=64`. trust +$3,436 @ 0.68, +$2,004 @ 0.78; OOS trust −$536, AUC 0.571. Archive: `backtesting-results/6-2-2026/2026-06-02-bbd7ba53.json` |
| 2026-06-02 | `127071d8` | same | — | — | — | — | Training `--save` val checkpoint (not live): val AUC 0.578, val trust −$73 |
| 2026-05-31 | `f69a03d3` | 99.1% spot | 1203 | 39 | 1019/30 | 273/27 | trust +$3,774 @ 0.68; AUC 0.864 |
| 2026-05-31 | `2cebf7ad` | same | 997 | 32 | 737/20 | 186/20 | Strict FP≤35 winner from seed bundle |
| 2026-05-31 | `dbe5983e` | same data | 198 | 16 | 87/8 | 91/11 | Replay only; schema drift vs archived 924/29 |

### Seed bundle @ 0.68 (all 10 runs, 2026-05-31)

| modelVersion | TP | FP | recall | AUC | Eligible (FP≤35) |
| --- | ---: | ---: | ---: | ---: | --- |
| `09c4b373` | 1358 | 61 | 76.1% | 0.847 | no |
| `020277b1` | 1337 | 52 | 74.9% | 0.865 | no |
| `6bac6244` | 1300 | 75 | 72.8% | 0.808 | no |
| `8446a974` | 1275 | 68 | 71.4% | 0.829 | no |
| **`f69a03d3`** | **1203** | **39** | 67.4% | 0.864 | no (+4 FP) |
| `0c7a8029` | 1200 | 75 | 67.2% | 0.800 | no |
| `a2bfc334` | 1164 | 52 | 65.2% | 0.852 | no |
| `1fe44431` | 1115 | 39 | 62.5% | 0.838 | no |
| **`2cebf7ad`** | **997** | **32** | **55.9%** | 0.834 | **yes (promoted)** |
| `4a623d79` | 1049 | 41 | 58.8% | 0.826 | no |

Threshold sweep on `2cebf7ad`: best in-band Trust P&L at **0.50** (+$2,946); live threshold still 0.78.

### Seed bundle @ 0.68 (2026-06-02, seq=64)

Command: `AI_MODEL_SEQUENCE_LENGTH=64 TRAIN_ITERATIONS=10 npm run train:gru:seed-bundle` (real-only data, 1,996 settled).

`eval-gru-seed-sweep.sh` @ 0.68 with **MAX_FP=50** auto-promoted **`bbd7ba53`** (run 6). Full-history backtest on promoted model (~2,308 sequences):

| modelVersion | TP | FP | recall | AUC | Eligible (FP≤50) |
| --- | ---: | ---: | ---: | ---: | --- |
| **`bbd7ba53`** | **1296** | **48** | 65.1% | 0.841 | **yes (promoted)** |

Training `--save` checkpoint (val selection, not sweep winner): **`127071d8`** (run 10) — val AUC 0.578, lowest val FP/FN weighted loss in bundle.

Threshold sweep on `bbd7ba53`: best in-band Trust P&L at **0.70** (+$3,094); live threshold still **0.78**.

## Feature defaults (2026-05 plan)

- **Sequence length:** `AI_MODEL_SEQUENCE_LENGTH=64` (promoted bundle 2026-06-02; seed-bundle script still defaults 32 unless overridden)
- **Enabled:** `spotentry`, `spotentry2`, `conviction`, `targetmovez`
- **Disabled groups:** `strategy`, `time`, `topup`
- **Disabled feature:** `edgePct`

## Shadow gate (Phase F)

Config (defaults in `run-gru-train-and-backtest.sh`):

- `AI_MODEL_BLOCK_IN_BAND_LOSSES=false`
- `AI_MODEL_SHADOW_GATE_LOGGING=true`

Analyze historical shadow impact:

```bash
cd functions && npm run analyze:shadow-gate
cd functions && npm run analyze:shadow-gate -- --since=2026-05-01
```

**2026-05-31 snapshot:** Only **4** settled trades have stored `aiPredWinProb` — insufficient for a shadow week on history. Run **paper trading** with the active model for ~1 week, then re-run `analyze:shadow-gate`. Enable blocking only if net shadow P&L is positive.

## Bounded tuning (Phase E)

```bash
cd functions && npm run train:gru:tune:bounded
# then seed-bundle confirm winners — log results here
```

## Tabular baseline (Phase D)

```bash
cd functions && npm run train:tabular
npm run backtest:tabular -- --threshold=0.68
npm run backtest:tabular -- --oos --threshold=0.68
```

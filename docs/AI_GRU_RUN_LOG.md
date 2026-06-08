# AI GRU run log

Chronological record of GRU training + backtest promotions. **Always log all three backtest slices** before promoting:

```bash
cd functions && ./scripts/run-gru-promotion-backtests.sh
# 1) --threshold=0.68  (run-log convention; compare to archived baselines)
# 2) env default 0.78
# 3) --oos --threshold=0.68
```

Archives: `functions/src/gru/reports/backtesting/<M-D-YYYY>/<modelVersion>.json` and `functions/src/gru/reports/training/<M-D-YYYY>/<modelVersion>.json` (backtest `slices`: `full@0.68`, `full@0.78`, `oos@0.68`). What those backtests score: [BACKTEST.md](./BACKTEST.md).

**2026-06-07:** Removed AI lower/upper confidence bounds — gating and analytics use **decision threshold only** (`p >= threshold` = win). Historical training snapshots may still list old bound env keys; live behavior is threshold-only.

## Primary promotion metric

- **TP / FP @ threshold 0.68** on full Firestore backtest (~3,200 sequences as of 2026-06-07)
- Guardrails: **FP ≤ 35** (strict) or **FP ≤ 50** (seed-bundle sweep default), **recall ≥ 40%**, `labelDeadzonePnl=0`
- Secondary: OOS month tail, trust P&L @ 0.68 / 0.78, dollar FN/FP cost on shadow window

## Seed bundle (required before `--save` promotion)

```bash
cd functions
npm run verify:spot-entry          # after backfill:spot-entry
TRAIN_ITERATIONS=10 npm run train:gru:seed-bundle
# eval-gru-seed-sweep @ 0.68, max_fp=50; promotes best TP within cap, then promotion trio
```

`run-gru-train-and-backtest.sh` defaults **`AI_MODEL_SEQUENCE_LENGTH=64`** and **empty** feature-disable env (30-feature lean schema).

## Head-to-head compare

```bash
cd functions
RESTORE_WINNER=2026-06-07-d44ce5ac npm run backtest:ab -- \
  2026-06-07-e423b7e3 2026-06-07-d44ce5ac
```

## Feature-schema note

**Current schema (2026-06-07):** **30** features in `AI_FEATURE_NAMES`; repo defaults disable **no groups and no individual features**. Removed from the codebase (not just toggled off): `edgePct`, `isStrategyDirectional`, `isStrategyMomentum`, `isTopUp`.

Older artifacts are **not fairly replayable** on today’s backtest without matching training env:

| Era                | Vector | Typical disable env                     | Fair replay?                                                    |
| ------------------ | -----: | --------------------------------------- | --------------------------------------------------------------- |
| Pre–Jun 2026       |     34 | `strategy,topup` + `edgePct`            | No — different feature indices                                  |
| Jun 7 transitional |     30 | `strategy,topup` + `edgePct` (env only) | Partial — same 30 names, zeros for removed slots in old weights |
| **Current**        |     30 | `""` / `""`                             | Yes                                                             |

Always match `AI_MODEL_DISABLE_FEATURE_GROUPS` / `AI_MODEL_DISABLE_FEATURES` to the training snapshot in the model archive or `latest-saved-model-metrics.json`.

## Incumbent baseline

| modelVersion              | TP @ 0.68 | FP @ 0.68 | TP @ 0.78 | FP @ 0.78 | ~Recall @ 0.68 | Notes                                                                          |
| ------------------------- | --------: | --------: | --------: | --------: | -------------: | ------------------------------------------------------------------------------ |
| `2026-05-31-dbe5983e`     |       924 |        29 |         — |         — |           ~52% | **Archived** (old 34-feature schema); replay today → ~198/16                   |
| `2026-05-31-2cebf7ad`     |       997 |        32 |       737 |        20 |          55.9% | Strict FP≤35 seed winner (May bundle)                                          |
| `2026-06-02-bbd7ba53`     |      1296 |        48 |      1009 |        30 |          65.1% | **Superseded** 2026-06-07; seq=64 May/June bundle                              |
| `2026-06-07-57eb823c`     |      1919 |        46 |      1562 |        32 |          67.9% | Best **FP @ 0.78** on recent data; trained with legacy disable env in snapshot |
| `2026-06-07-d44ce5ac`     |      1827 |        45 |      1407 |        36 |          64.6% | **FP≤50 sweep winner** (Jun 7 bundle @ 0.68)                                   |
| **`2026-06-07-e423b7e3`** |  **2012** |    **85** |  **1656** |    **56** |      **71.1%** | **Active** (Jun 7 seed bundle run 1; +TP / +FP vs `57eb823c`)                  |

**Promotion caveat (2026-06-07):** At `@ 0.68` with **FP ≤ 50**, sweep math favors **`d44ce5ac`** (1827/45) over **`e423b7e3`** (2012/85). Live **`e423b7e3`** trades recall for FP — re-promote `d44ce5ac` or `57eb823c` if FP guardrail matters more than raw TP.

## Run entries

| Date       | modelVersion   | Backfill   |  TP@0.68 | FP@0.68 | TP@0.78 | FP@0.78 | OOS TP/FP@0.68 | Notes                                                                                                                                       |
| ---------- | -------------- | ---------- | -------: | ------: | ------: | ------: | -------------: | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-06-07 | **`e423b7e3`** | spot cycle | **2012** |  **85** |    1656 |      56 |         591/43 | **Promoted** (seed bundle run 1/10, 2,904 settled). AUC 0.829 full @ 0.68. Archive: `src/gru/reports/backtesting/6-7-2026/2026-06-07-e423b7e3.json` |
| 2026-06-07 | `57eb823c`     | same       |     1919 |      46 |    1562 |      32 |         512/39 | Prior bundle winner on same day; **lower FP** @ 0.78 (AUC 0.880). Legacy disable env in artifact.                                           |
| 2026-06-07 | `d44ce5ac`     | same       |     1827 |      45 |    1407 |      36 |         537/40 | FP≤50 eligible sweep winner (not live). `/remove-feature isMarketOther` retrain hurt FP → re-promoted baseline.                             |
| 2026-06-07 | —              | —          |        — |       — |       — |       — |              — | **Schema cleanup:** dropped `edgePct`, `isStrategy*`, `isTopUp` from `AI_FEATURE_NAMES` (34→30). Defaults: no disabled groups/features.     |
| 2026-06-02 | `bbd7ba53`     | spot cycle |     1296 |      48 |    1009 |      30 |         351/40 | trust +$3,436 @ 0.68; OOS AUC 0.571. Archive: `src/gru/reports/backtesting/6-2-2026/2026-06-02-bbd7ba53.json`                                       |
| 2026-05-31 | `f69a03d3`     | 99.1% spot |     1203 |      39 |    1019 |      30 |         273/27 | Superseded by Jun 2 bundle                                                                                                                  |
| 2026-05-31 | `2cebf7ad`     | same       |      997 |      32 |     737 |      20 |         186/20 | Strict FP≤35 winner (May seed bundle)                                                                                                       |
| 2026-05-31 | `dbe5983e`     | same data  |      198 |      16 |      87 |       8 |          91/11 | Replay only; schema drift vs archived 924/29                                                                                                |

### Seed bundle @ 0.68 (2026-06-07, seq=64, 30 features)

Command: `TRAIN_ITERATIONS=10 npm run train:gru:seed-bundle` (2,904 settled, real-only).

Full-history backtest (~3,224 sequences). **FP ≤ 50 eligible** runs only:

| modelVersion   |       TP |     FP | recall |   AUC | Eligible                       |
| -------------- | -------: | -----: | -----: | ----: | ------------------------------ |
| **`d44ce5ac`** | **1827** | **45** |  64.6% | 0.850 | **yes (sweep winner @ FP≤50)** |
| `d816ac69`     |     1762 |     40 |  62.3% | 0.864 | yes (best FP, lower TP)        |
| `17472412`     |     2043 |     72 |  72.2% | 0.852 | no                             |
| **`e423b7e3`** | **2012** | **85** |  71.1% | 0.829 | no (**live**)                  |

Training `--save` on run 1 left **`e423b7e3`** as latest before/alongside sweep — confirm promotion intent when FP cap binds.

### Seed bundle @ 0.68 (2026-05-31)

See archived table in git history; strict **FP≤35** winner: **`2cebf7ad`** (997/32).

### Seed bundle @ 0.68 (2026-06-02, seq=64)

Promoted **`bbd7ba53`** (1296/48 @ 0.68, MAX_FP=50). Threshold sweep: best pred-win trust P&L at **0.70** (+$3,094); live threshold **0.78**.

## Feature defaults (current)

- **Sequence length:** `AI_MODEL_SEQUENCE_LENGTH=64` (`run-gru-train-and-backtest.sh` default)
- **Feature count:** **30** (`AI_FEATURE_NAMES` in `functions/src/gru/training/features.ts`)
- **Ablation groups (all ON by default):** `market`, `microstructure`, `time`, `conviction`, `spotentry`, `spotentry2`
- **Disabled groups / features (repo default):** none (`AI_MODEL_DISABLE_FEATURE_GROUPS=""`, `AI_MODEL_DISABLE_FEATURES=""`)
- **Removed from schema (2026-06-07):** `edgePct`, `isStrategyDirectional`, `isStrategyMomentum`, `isTopUp` — use `/remove-feature` only for features still in `AI_FEATURE_NAMES`

## Shadow gate (Phase F)

Config (defaults in `run-gru-train-and-backtest.sh`):

- `AI_MODEL_BLOCK_PREDICTED_LOSSES=false`
- `AI_MODEL_SHADOW_GATE_LOGGING=true`

Analyze historical shadow impact:

```bash
cd functions && npm run analyze:shadow-gate
cd functions && npm run analyze:shadow-gate -- --since=2026-06-01
```

Re-run after ~1 week of paper/live entries with stored `aiPredWinProb` before enabling `AI_MODEL_BLOCK_PREDICTED_LOSSES`.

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

## Feature ablation (one-off)

```bash
cd functions && npm run train:ablation
# or /remove-feature <name> workflow — log TP/FP @ 0.68 here
```

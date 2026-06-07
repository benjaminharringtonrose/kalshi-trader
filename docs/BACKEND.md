# Backend — Firebase Cloud Functions

The backend lives in `functions/` and runs on Firebase Cloud Functions (2nd gen, Node.js 22). It owns market scanning, strategy execution, exits/settlements, risk enforcement, and persistence.

---

## Runtime overview

```text
Cloud Scheduler
  ├─ tradingEngine (every 1 min; see inner loop below)
  └─ prunePriceHistoryDaily (1:35 PM America/New_York)

HTTPS callable
  └─ commandHandler
      ├─ pause / resume
      ├─ reset_paper
      ├─ toggle_strategy
      ├─ toggle_paper
      ├─ update_config
      ├─ refresh_trades_from_kalshi
      ├─ sync_kalshi_app_trades (legacy subset)
      └─ reconcile_pnl (standalone settlement reconcile)

Firestore trigger (Eventarc)
  └─ onTradeCreatedPush
      └─ new trades/{id} → Expo push to registered devices (see PUSH_NOTIFICATIONS.md)
```

**`tradingEngine` inner loop** ([`functions/src/index.ts`](../functions/src/index.ts)): each scheduled run executes **`runTradingCycle`** up to **`iterationsPerRun` (5)** times. After each iteration (except the last), the function sleeps so that **elapsed + sleep ≥ `SCAN_INTERVAL_MS`** (default 10s). That yields up to ~50s of trading activity per minute when each cycle is slow.

**Optional Kalshi app trade sync:** On the **first** iteration of a run, `runTradingCycle` may call `syncKalshiAppTradesFromApi` when `SYNC_KALSHI_APP_TRADES` is true and the min-interval throttle allows ([`functions/src/bot/trading-engine.ts`](../functions/src/bot/trading-engine.ts)). This backfills Firestore `trades` from Portfolio fills for orders not created by the bot. The dashboard **`refresh_trades_from_kalshi`** command runs the manual sync (`ignoreConfig`) with the longer fills lookback, **market reconciliation** (same as below), **then settlement P&L reconcile** (`reconcileSettlementPnlAgainstMarkets` + finalize), sharing one per-request **`getMarketCached`** for both reconcile passes ([`functions/src/services/kalshi-external-trade-sync.ts`](../functions/src/services/kalshi-external-trade-sync.ts), [`functions/src/services/settlement-pnl-reconcile.ts`](../functions/src/services/settlement-pnl-reconcile.ts)). The legacy **`sync_kalshi_app_trades`** command still runs fills + market reconciliation only (no standalone settlement pass). **`reconcile_pnl`** runs settlement reconcile alone. For all manual paths: it merges buy-fill totals when an order id is already linked, and refreshes title / `marketCloseAt` / settlement from the Kalshi market API when placeholders (e.g. "Target Price: TBD") resolve or the market finalizes. Trades in **`pending`** status are treated like **`open`/`partial`** for market reconciliation.

---

## Trading cycle architecture

`bot/trading-engine.ts` is a **thin dispatcher** (~280 LOC). It loads state, runs cross-cutting prep work (auto-resume, spot-move push, Kalshi app sync, entry-hours schedule reconcile), then picks a **cycle mode** and hands off:

```mermaid
flowchart TD
  TE[trading-engine<br/>runTradingCycle] --> PREP[Prep work<br/>state · overrides · auto-resume · sync · schedule]
  PREP --> SEL[cycle/mode-selector<br/>selectCycleMode - pure]
  SEL --> M{mode}

  M -->|manual-pause| MP[cycle/idle-minimal<br/>runManualPauseCycle]
  M -->|idle-minimal| IM[cycle/idle-minimal<br/>runIdleMinimalCycle]
  M -->|idle-heavy| IH[cycle/idle-heavy<br/>runIdleHeavyCycle]
  M -->|full| F[cycle/full-cycle<br/>runFullCycle]

  MP --> ST[writeStatusDocs]
  IM --> ST
  IH --> ST
  F --> ST
```

| Mode           | Triggered when                                          | What runs                                                     |
| -------------- | ------------------------------------------------------- | ------------------------------------------------------------- |
| `manual-pause` | Operator pressed Pause (not entry-hours auto-pause)     | Backfill placeholder titles + sync daily P&L + status writes  |
| `idle-minimal` | Restricted entry hour, heavy pass already ran this hour | Backfill + settle outstanding + status writes                 |
| `idle-heavy`   | Restricted entry hour, first tick of the hour           | Exits + settlements + scanned-markets snapshot, no broad scan |
| `full`         | Normal operation                                        | Scan → strategy → entries → exits → settlements               |

`state.entryHoursHeavyIdleLastEtHour` tracks which ET hour has already run the heavy pass so subsequent ticks within the same hour collapse to `idle-minimal`. Dry-run intentionally bypasses `manual-pause` so a paused bot can still be dry-run end-to-end. See [TRADE_DECISION_FLOW.md](./TRADE_DECISION_FLOW.md#cycle-mode-dispatcher) for the full flowchart.

### Full cycle (the common path)

1. Load state + overrides + positions ([`bot/trading-engine.ts`](../functions/src/bot/trading-engine.ts)).
2. `fetchOpenMarkets` → `tradeableMarketsForActiveStrategies` → `fetchOrderbooksForMarkets` ([`bot/market/scanner.ts`](../functions/src/bot/market/scanner.ts)).
3. `buildPriceHistoryMap`; load **Coinbase spot** and **`loadTradesForTradingCycle`** in parallel (`Promise.all`).
4. **Preload AI sequence tail** once per cycle (`loadTradeTailForAiSequence`) — avoids N+1 reads inside the executor loop.
5. `StrategyRegistry.evaluate` → signals.
6. For each signal: `executeTrade` ([`bot/trade/executor.ts`](../functions/src/bot/trade/executor.ts)).
7. `checkExits` ([`bot/trade/exit-monitor.ts`](../functions/src/bot/trade/exit-monitor.ts)).
8. `checkSettlements` ([`bot/settlement/live-settlement.ts`](../functions/src/bot/settlement/live-settlement.ts)).
9. Loss-streak auto-pause check.
10. `Promise.all(saveState, refreshKalshiBalanceIfLive)`, then `writeStatusDocs` so `bot/risk` includes the up-to-date Kalshi balance.

---

## Trading cycle performance and latency

- **Main path (full scan):** [`bot/cycle/full-cycle.ts`](../functions/src/bot/cycle/full-cycle.ts). After `buildPriceHistoryMap`, **Coinbase spot map** and **`loadTradesForTradingCycle`** run concurrently (`Promise.all`). Helper: `fetchCoinbaseSpotMapForFullCycle` in [`bot/cycle/cycle-shared.ts`](../functions/src/bot/cycle/cycle-shared.ts).
- **Idle-heavy path (open positions only):** [`bot/cycle/idle-heavy.ts`](../functions/src/bot/cycle/idle-heavy.ts). Coinbase spot fetch for open-position tickers; `fetchMarketCandidatesForTickers` loads each ticker's market + orderbook with **`ENTRY_HOURS_IDLE_TICKER_FETCH_CONCURRENCY`** (default 4) via `mapWithConcurrency`.
- **Price history:** Per-ticker Firestore load/save uses **`PRICE_HISTORY_FIRESTORE_CONCURRENCY`** (default 8) and `mapWithConcurrency` ([`utils/concurrency.ts`](../functions/src/utils/concurrency.ts)).
- **AI prior trades:** `loadTradeTailForAiSequence` runs **once per cycle** in `full-cycle.ts` and is passed into `executor.executeTrade` as `aiPriorTradesOverride`, eliminating N+1 Firestore reads inside the signal loop.
- **Title backfill:** `backfillOpenTitlesFromMarketData` parallelizes market lookups with **`TITLE_BACKFILL_FETCH_CONCURRENCY`** (4) and flushes resolved titles via a single **`updateTradesBatch`**.
- **End of cycle:** **`refreshKalshiBalanceIfLive`** (live only) runs in parallel with **`saveState`**; **`writeStatusDocs`** runs after both so `risk` status includes an up-to-date Kalshi balance.

**Live IOC orders** ([`bot/trade/executor.ts`](../functions/src/bot/trade/executor.ts)): directional buys use `immediate_or_cancel` with **`retry`** up to **`IOC_ORDER_MAX_ATTEMPTS`** (2), with exponential backoff between attempts. Retries run when the API throws or when the fill is below the minimum contracts threshold.

### Further optimizations (not implemented)

- Tune **`ORDERBOOK_MIN_INTERVAL_MS`** (default 120 ms) in [`bot/market/scanner.ts`](../functions/src/bot/market/scanner.ts) if Kalshi rate limits allow (fewer gaps between sequential orderbook fetches).
- Optional **bounded concurrency** for `getMarketOrderbook` (today: throttle + sequential) — higher throughput but easier to hit 429s.
- **Firebase / Cloud Functions:** **min instances** (or similar) to reduce cold-start tail latency — infrastructure setting, not app code.

---

## Folder layout (`functions/src/bot/`)

```text
bot/
  trading-engine.ts        # thin dispatcher
  cycle/                   # one handler per cycle mode + shared cycle helpers
    mode-selector.ts       # pure: state + clock → CycleMode
    context.ts             # CycleContext (shared per-cycle state)
    full-cycle.ts          # scan → entries → exits → settlements
    idle-heavy.ts          # exits + settlements + scan snapshot, no entries
    idle-minimal.ts        # backfill + settle + status writes (also handles manual-pause)
    cycle-shared.ts        # helpers used across cycle modes
    dashboard-projection.ts# bot/risk + bot/config + bot/signals status writes
    persistence.ts         # CyclePersistence Unit of Work (batched Firestore mutations)
    trades-window.ts       # computeTradesLowerBoundIso
  market/                  # Kalshi market discovery + scan-result projection
    scanner.ts
    scanned-market.ts
    crypto-scan-prefixes.ts
  policy/                  # pure pre-trade gates / schedules
    risk.ts                # RiskManager (synchronous; persistence delegated to UoW)
    entry-hours.ts
    loss-streak-pause.ts
  trade/                   # live order placement + exit lifecycle
    executor.ts
    exit-monitor.ts
  settlement/              # open → settled transition + Kalshi sanity-check
    live-settlement.ts
  strategies/              # signal generation
    registry.ts
    ev-directional.ts
    momentum-trend.ts
    types.ts
    buy-deferral-codes.ts
```

## Core entry points

| File                                                 | Purpose                                                                                                    |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `functions/src/index.ts`                             | Exports `tradingEngine`, `prunePriceHistoryDaily`, `trainGruModel`, `commandHandler`, `onTradeCreatedPush` |
| `functions/src/bot/trading-engine.ts`                | Thin dispatcher: prep work, mode selection, delegate to handler                                            |
| `functions/src/bot/cycle/`                           | Cycle-mode handlers + per-cycle UoW persistence + dashboard projection                                     |
| `functions/src/bot/market/`                          | Market scanner, scanned-market projection, crypto prefix constants                                         |
| `functions/src/bot/policy/`                          | `RiskManager`, entry-hours predicate, loss-streak evaluator                                                |
| `functions/src/bot/trade/`                           | IOC executor + exit monitor (the two largest files)                                                        |
| `functions/src/bot/settlement/`                      | `checkSettlements` (open → settled with per-trade P&L)                                                     |
| `functions/src/bot/strategies/`                      | `StrategyRegistry`, `ev-directional`, `momentum-trend` helper                                              |
| `functions/src/services/`                            | Kalshi SDK client, Coinbase, settlement reconcile, app trade sync, push                                    |
| `functions/src/persistence/firestore-persistence.ts` | All Firestore reads/writes/deletes/pruning helpers                                                         |
| `functions/src/config/index.ts`                      | Env/default source of truth + runtime override application                                                 |
| `functions/src/types/`                               | Shared domain types (barrel)                                                                               |
| `functions/src/utils/`                               | `logger`, `concurrency`, `retry`, `fill-compat`, `market-title`, `pnl`, `stable-json`, `ticker-display`, … |

---

## Firestore model

| Collection                | Document                  | Notes                                                                                         |
| ------------------------- | ------------------------- | --------------------------------------------------------------------------------------------- |
| `bot`                     | `state`                   | `PersistedState` (`paused`, `scanCount`, `paperBalance`, optional `paperTradeOverride`, etc.) |
| `bot`                     | `risk`                    | `RiskStatus` snapshot for dashboard gauges                                                    |
| `bot`                     | `config`                  | Runtime config mirror used by frontend                                                        |
| `bot`                     | `configOverrides`         | Global dashboard overrides                                                                    |
| `bot`                     | `configOverridesByMarket` | Per-market override map (`KXBTC`, `KXETH`, `KXSOL`, `KXXRP`, `KXDOGE`, `KXBNB`, `KXHYPE`, …)  |
| `bot`                     | `signals`                 | Latest `signals` + `scannedMarkets`                                                           |
| `bot`                     | `aiModel`                 | AI model status (`enabled`, `latest`, `lastError`)                                            |
| `trades`                  | `{id}`                    | `TradeRecord` rows (including top-up/hedge rows)                                              |
| `positions`               | `{ticker}`                | Open aggregated position by ticker                                                            |
| `alerts`                  | `{id}`                    | Alert feed rows                                                                               |
| `priceHistory`            | `{ticker}`                | Recent snapshots plus `peakRoiPct`                                                            |
| `modelTrainingRuns`       | `{runId}`                 | Historical AI training run summaries (`valAuc`, `valLoss`, sample counts, model version)      |
| `bot/pushDevices/devices` | `{deviceId}`              | Expo push tokens for trade alerts ([PUSH_NOTIFICATIONS.md](./PUSH_NOTIFICATIONS.md))          |

---

## AI model: how it works and affects decisions

See [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md) for the full pipeline. Implemented across:

- Training schedule + trigger: [`functions/src/index.ts`](../functions/src/index.ts)
- Trainer + persistence: [`functions/src/gru/training/trainer.ts`](../functions/src/gru/training/trainer.ts)
- Inference + model loading: [`functions/src/gru/models/inference.ts`](../functions/src/gru/models/inference.ts)
- Gate helpers (parity with analytics): [`functions/src/gru/evaluation/ai-gate.ts`](../functions/src/gru/evaluation/ai-gate.ts)
- Trade execution: [`functions/src/bot/trade/executor.ts`](../functions/src/bot/trade/executor.ts)

### Training lifecycle

1. `trainGruModel` runs on schedule (`AI_MODEL_SCHEDULE_CRON`) when `AI_MODEL_SCHEDULED_TRAINING_ENABLED` is true.
2. Trainer loads settled **bot** trades (Kalshi `external: true` imports excluded), optionally merges synthetic JSONL (`AI_TRAINING_SYNTHETIC_JSONL`, default `none`), requires at least `AI_MODEL_MIN_SETTLED_TRADES`, builds sequence dataset, trains GRU, and computes validation metrics.
3. Artifacts (`model.json`, `weights.bin`, `metadata.json`) upload to Cloud Storage:
   - versioned: `ai-models/gru/runs/{modelVersion}`
   - rolling latest: `ai-models/gru/latest`
4. Trainer writes `bot/aiModel` status and `modelTrainingRuns/{runId}` history.
5. Manual train: `npm run train:gru` (metrics-only by default); `npm run train:gru -- --save` promotes best iteration. Baseline env: [`functions/scripts/run-gru-train-and-backtest.sh`](../functions/scripts/run-gru-train-and-backtest.sh).

### Inference lifecycle

- On each entry, `executeTrade` calls `predictTradeOutcome(...)` before order placement (inference is **not** skipped when `AI_MODEL_ENABLED` is false — that flag mainly controls cycle tail preload and dashboard labeling).
- Loads `bot/aiModel.latest` artifacts, builds a length-`sequenceLength` tensor from prior trades + current signal, applies saved normalization and temperature, returns `aiPredWinProb`, `aiPredConfidence`, `aiPredLabel`, `aiModelVersion`, `aiPredAt`.
- Missing model or failed load → `null` (warn log); entry continues unless **block** mode rejects (below).

### How it affects the bot

| Control                                               | Default | Effect                                                                                      |
| ----------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------- |
| `AI_MODEL_BLOCK_PREDICTED_LOSSES` (`blockPredictedLosses`) | `false` | When **true**, skip entry if `aiPredLabel !== "win"` (`p < confidenceThreshold`).           |
| `AI_MODEL_CONFIDENCE_THRESHOLD`                       | `0.78`  | Win vs loss label; also used by block gate and analytics parity.                            |
| `AI_MODEL_DECISION_MULTIPLIER`                        | `1`     | When `> 1`, predicted **win** labels can scale contract count (capped by risk and depth).   |
| Estimated P&L floor                                   | —       | Entries with estimated P&L &lt; **$0.50** are skipped before AI (independent of the model). |

All predictions use `confidenceThreshold` for win/loss labeling and gating. On executed trades, AI fields are persisted on `TradeRecord` for backtest and dashboard analysis.

---

## Command handler semantics

`commandHandler` accepts:

- `pause` / `resume`
- `reset_paper`
  - resets `bot/state` paper fields and counters
  - sets `archived: true` on `trades` where `paperTrade === true` (live / Kalshi-import rows unchanged)
  - deletes `positions`, `alerts`
  - clears `peakRoiPct` from all `priceHistory` docs
- `toggle_strategy`
- `toggle_paper` (uses `paperTradeOverride`; also updates `bot/config.paperTrade`)
- `update_config`
  - writes global overrides to `bot/configOverrides`
  - writes market-scoped overrides to `bot/configOverridesByMarket`
  - strips global-only knobs from market scope payloads
- `reconcile_pnl` (runs settlement P&L reconciliation only)
- `refresh_trades_from_kalshi` (manual Kalshi fills sync + market reconciliation + settlement P&L reconcile; no-op message in paper mode)
- `sync_kalshi_app_trades` (manual fills sync + market reconciliation; unchanged for callers that relied on split workflow)

---

## Settlement / P&L notes

Owned by [`bot/settlement/live-settlement.ts`](../functions/src/bot/settlement/live-settlement.ts) and [`services/settlement-pnl-strategy.ts`](../functions/src/services/settlement-pnl-strategy.ts).

- Settlement is triggered when Kalshi reports a binary `yes`/`no` `result` on a market with an open position **or** open trades.
- **P&L is computed per trade** (no cost-share allocation). Priority:
  1. **Fills-based** if the row has fills (`pnlFromTradeFills`).
  2. **Stored contracts × result** (`computeTradeSettlementPnl(yesContracts, noContracts, totalCost, result)`).
  3. **Inferred hold-to-expiry** fallback.
- Trade-row updates per ticker are flushed in **one `updateTradesBatch`** call.
- The position doc is `deletePosition`-d after the ticker settles.
- A sanity check sums the bot's per-trade P&L against Kalshi's ticker total (`fetchRealSettlementPnl`); mismatches are logged (off-by-fees is normal).
- Null-PnL backfill (`settled` rows with `pnl == null`) is delegated to `reconcileSettlementPnlAgainstMarkets` in [`services/settlement-pnl-reconcile.ts`](../functions/src/services/settlement-pnl-reconcile.ts), which is fill-aware and batched.

This replaces the prior cost-share allocation logic, which produced large per-row P&L errors when a single ticker had mixed YES/NO trades.

---

## Auto-pause controls

Loss-streak auto-pause is global and supports two triggers within a rolling window:

- loss count threshold (`LOSS_STREAK_MIN_LOSSES`)
- rolling loss amount threshold (`LOSS_STREAK_MAX_LOSS_AMOUNT`)

Optional auto-resume after N hours when paused **only** by loss-streak: `LOSS_STREAK_AUTO_RESUME_AFTER_HOURS` (default `0` = off; capped at 12 in config).

If either trigger is hit and auto-pause is enabled, the bot is paused and a critical alert is emitted.

---

## Current defaults (from `functions/src/config/index.ts`)

Defaults below match `optionalNum` / `optionalBool` fallbacks. Close-time window defaults for **`SHORT_TERM_MAX_CLOSE_HOURS`** and **`SHORT_TERM_MIN_CLOSE_MINUTES`** are seeded from [`functions/src/constants/fifteenMinuteScanner.ts`](../functions/src/constants/fifteenMinuteScanner.ts) (currently **2** hours and **1** minute) unless overridden by env.

### Risk + signal (scanner filters)

| Variable                                     | Default                                                     |
| -------------------------------------------- | ----------------------------------------------------------- |
| `MAX_POSITION_SIZE`                          | `50`                                                        |
| `MAX_OPEN_POSITIONS`                         | `7`                                                         |
| `DAILY_LOSS_LIMIT`                           | `500`                                                       |
| `TOTAL_CAPITAL_LIMIT`                        | `250`                                                       |
| `LOSS_STREAK_PAUSE_ENABLED`                  | `false`                                                     |
| `LOSS_STREAK_MIN_LOSSES`                     | `3`                                                         |
| `LOSS_STREAK_WINDOW_MINUTES`                 | `60`                                                        |
| `LOSS_STREAK_MAX_LOSS_AMOUNT`                | `50`                                                        |
| `LOSS_STREAK_AUTO_RESUME_AFTER_HOURS`        | `0`                                                         |
| `MIN_VOLUME`                                 | `25000`                                                     |
| `MIN_VOLUME_15M`                             | unset unless explicitly provided                            |
| `SHORT_TERM_MAX_CLOSE_HOURS`                 | `2` (from `FIFTEEN_MINUTE_SCANNER_DEFAULTS` unless env set) |
| `SHORT_TERM_MIN_CLOSE_MINUTES`               | `1`                                                         |
| `MIN_MINUTES_AFTER_OPEN`                     | `0`                                                         |
| `MIN_MINUTES_BEFORE_CLOSE`                   | `1`                                                         |
| `MAX_MINUTES_TO_CLOSE`                       | `16`                                                        |
| `COIN_FLIP_MAX_MID_DEVIATION`                | `0`                                                         |
| `DISABLED_ENTRY_HOURS_ET`                    | `[]`                                                        |
| `ENTRY_HOURS_STRICT_MODE_ENABLED`            | `false`                                                     |
| `ENTRY_HOURS_STRICT_MIN_STRIKE_DISTANCE_PCT` | `0.5`                                                       |

Scanner close-time filtering uses **`shortTermMinCloseMinutes`** and **`shortTermMaxCloseHours`** only (no separate `SHORT_TERM_ONLY` flag).

### Momentum / strategy

| Variable                                          | Default  |
| ------------------------------------------------- | -------- |
| `MOMENTUM_MIN_SNAPSHOTS`                          | `4`      |
| `MOMENTUM_MIN_TREND_STRENGTH`                     | `0.6`    |
| `MOMENTUM_MIN_PRICE_MOVE`                         | `0.001`  |
| `MOMENTUM_MIN_EDGE_PCT`                           | `3`      |
| `MOMENTUM_MIN_ENTRY_IMPLIED_ASK`                  | `0.55`   |
| `MOMENTUM_MAX_ENTRY_IMPLIED_ASK`                  | `0.88`   |
| `MOMENTUM_CHEAP_ENTRY_MAX_IMPLIED_ASK`            | `0.65`   |
| `MOMENTUM_CHEAP_ENTRY_MIN_EDGE_MULT`              | `1.5`    |
| `MOMENTUM_CHEAP_ENTRY_MIN_TREND_MULT`             | `1.2`    |
| `MOMENTUM_MIN_COUNTERPARTY_DEPTH`                 | `8`      |
| `MOMENTUM_OPENING_SNIPE_ENABLED`                  | `true`   |
| `MOMENTUM_OPENING_MIN_DOMINANCE`                  | `0.05`   |
| `MOMENTUM_LOOSE_LISTING_FILTER`                   | `true`   |
| `MOMENTUM_MIN_LISTING_VOLUME`                     | `0`      |
| `MOMENTUM_MAX_SPREAD`                             | `0.06`   |
| `MOMENTUM_MAX_DIRECTIONAL_SPREAD`                 | `0`      |
| `MOMENTUM_DEPTH_WEIGHT`                           | `0.05`   |
| `MOMENTUM_MIN_DISPLACEMENT`                       | `0.005`  |
| `MOMENTUM_PROB_BOOST_PER_STRENGTH`                | `0.15`   |
| `MOMENTUM_MIN_POSITION_SIZE`                      | `20`     |
| `MOMENTUM_POSITION_SIZING_MODE`                   | `edge`   |
| `MOMENTUM_POSITION_SIZING_TREND_WEIGHT`           | `0.5`    |
| `MOMENTUM_POSITION_SIZING_SPREAD_REF`             | `0.15`   |
| `MOMENTUM_LOSS_COOLDOWN_MS`                       | `120000` |
| `MOMENTUM_MIN_STRIKE_DISTANCE_PCT`                | `0.2`    |
| `MOMENTUM_SPOT_DISTANCE_WEIGHT`                   | `0.1`    |
| `MOMENTUM_SPOT_MOMENTUM_WEIGHT`                   | `0.05`   |
| `MOMENTUM_SPOT_CONFIRMATION_REQUIRED`             | `false`  |
| `MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY`               | `78`     |
| `MOMENTUM_VOLUME_MIN_TREND_FOR_ENTRY`             | `0.6`    |
| `MOMENTUM_EMA_CROSS_CONFIRM_ENABLED`              | `true`   |
| `MOMENTUM_TOP_UP_ENABLED`                         | `true`   |
| `MOMENTUM_TOP_UP_COOLDOWN_MS`                     | `60000`  |
| `MOMENTUM_TOP_UP_MIN_CYCLES_SINCE_OPEN`           | `3`      |
| `MOMENTUM_TOP_UP_MIN_MS_SINCE_FIRST_OPEN`         | `300000` |
| `MOMENTUM_TOP_UP_MAX_COUNT`                       | `1`      |
| `MOMENTUM_TOP_UP_EDGE_MULTIPLIER`                 | `1.3`    |
| `MOMENTUM_TOP_UP_TREND_MULTIPLIER`                | `1.5`    |
| `MOMENTUM_TOP_UP_MAX_MINUTES_TO_CLOSE`            | `10`     |
| `MOMENTUM_TOP_UP_MIN_SPOT_VS_STRIKE_PCT`          | `0.15`   |
| `MOMENTUM_HIGH_EDGE_DEFER_MIN_EDGE_PCT`           | `20`     |
| `MOMENTUM_HIGH_EDGE_DEFER_MAX_MARKET_AGE_MINUTES` | `1`      |
| `MOMENTUM_HIGH_EDGE_DEFER_MIN_SPREAD`             | `0.04`   |
| `MOMENTUM_HIGH_EDGE_DEFER_THIN_HISTORY_EXTRA`     | `0`      |
| `MOMENTUM_HIGH_EDGE_DEFER_ENABLED`                | `true`   |
| `MOMENTUM_DUAL_LEG_EDGE_ENABLED`                  | `false`  |

### Exit

| Variable                              | Default  |
| ------------------------------------- | -------- |
| `EXIT_MONITOR_ENABLED`                | `true`   |
| `EXIT_MIN_PROFIT_PCT`                 | `0`      |
| `EXIT_TP_DECLINING_SNAPSHOTS`         | `4`      |
| `EXIT_TRAIL_GIVEBACK_PCT_POINTS`      | `0`      |
| `EXIT_TRAIL_MIN_PEAK_PROFIT_PCT`      | `2`      |
| `EXIT_CLOSE_DEADLINE_MINUTES`         | `3`      |
| `EXIT_STOP_LOSS_PCT`                  | `18`     |
| `EXIT_STOP_LOSS_SPOT_PROXIMITY_PCT`   | `0.5`    |
| `EXIT_REVERSAL_EXIT_ENABLED`          | `true`   |
| `EXIT_REVERSAL_MIN_SNAPSHOTS`         | `8`      |
| `EXIT_REVERSAL_TREND_STRENGTH`        | `0.72`   |
| `EXIT_REVERSAL_MIN_HOLD_MS`           | `120000` |
| `EXIT_REVERSAL_MIN_DISPLACEMENT`      | `0.012`  |
| `EXIT_REVERSAL_MIN_PRICE_MOVE`        | `0.002`  |
| `EXIT_HEDGE_ENABLED`                  | `true`   |
| `EXIT_HEDGE_MAX_MINUTES_TO_CLOSE`     | `5`      |
| `EXIT_HEDGE_SIZE_MULTIPLIER`          | `1.5`    |
| `EXIT_EARLY_TP_ENABLED`               | `true`   |
| `EXIT_EARLY_TP_PRICE`                 | `0.95`   |
| `EXIT_EARLY_TP_MIN_MINUTES_LEFT`      | `8`      |
| `EXIT_EARLY_TP_MAX_SPOT_DISTANCE_PCT` | `0.03`   |
| `EXIT_EARLY_CL_ENABLED`               | `false`  |
| `EXIT_EARLY_CL_PRICE`                 | `0.09`   |
| `EXIT_EARLY_CL_MIN_MINUTES_LEFT`      | `9`      |

### Market universe + infra

| Variable                                 | Default                                                                |
| ---------------------------------------- | ---------------------------------------------------------------------- |
| `PAPER_TRADE`                            | `false`                                                                |
| `PAPER_INITIAL_BALANCE`                  | `10000`                                                                |
| `SCAN_INTERVAL_MS`                       | `10000`                                                                |
| `ORDERBOOK_MIN_INTERVAL_MS`              | `120`                                                                  |
| `ORDERBOOK_MAX_RETRIES`                  | `12`                                                                   |
| `ORDERBOOK_RETRY_BASE_MS`                | `500`                                                                  |
| `CRYPTO_ONLY`                            | `true`                                                                 |
| `CRYPTO_EXCLUDE_EVENT_PREFIXES`          | `KXSOLAR`                                                              |
| `CRYPTO_EVENT_PREFIXES`                  | `KXBTC`, `KXSOL`, `KXXRP`, `KXBNB`, `KXETH`, `KXDOGE` (comma env list) |
| `CRYPTO_USE_SERIES_MARKET_FETCH`         | `true`                                                                 |
| `CRYPTO_SERIES_TICKERS`                  | `[]`                                                                   |
| `CRYPTO_INTRADAY_ONLY`                   | `true`                                                                 |
| `CRYPTO_15M_ONLY`                        | `true`                                                                 |
| `CRYPTO_EXCLUDE_TICKER_PREFIXES`         | `[]` (optional comma list to exclude series/ticker prefixes)           |
| `SYNC_KALSHI_APP_TRADES`                 | `false`                                                                |
| `SYNC_KALSHI_APP_TRADES_LOOKBACK_HOURS`  | `24`                                                                   |
| `SYNC_KALSHI_APP_TRADES_MIN_INTERVAL_MS` | `0`                                                                    |

### AI model

Defaults match `buildAiModelConfigFromEnv()` in [`functions/src/config/index.ts`](../functions/src/config/index.ts). The GRU uses a **30-feature** schema (`AI_FEATURE_NAMES` in [`functions/src/gru/training/features.ts`](../functions/src/gru/training/features.ts)). Feature toggles default to **no** disabled groups or individual features (`AI_MODEL_DISABLE_FEATURE_GROUPS=""`, `AI_MODEL_DISABLE_FEATURES=""`); ablation groups include `market`, `microstructure`, `time`, `conviction`, `spotentry`, and `spotentry2`.

| Variable                                        | Default                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| `AI_MODEL_ENABLED`                              | `true`                                                            |
| `AI_MODEL_BLOCK_PREDICTED_LOSSES`                 | `false`                                                           |
| `AI_MODEL_SEQUENCE_LENGTH`                      | `64`                                                              |
| `AI_MODEL_VALIDATION_SPLIT`                     | `0.25`                                                            |
| `AI_MODEL_EPOCHS`                               | `30`                                                              |
| `AI_MODEL_BATCH_SIZE`                           | `64`                                                              |
| `AI_MODEL_LEARNING_RATE`                        | `0.0012`                                                          |
| `AI_MODEL_GRU_UNITS`                            | `32`                                                              |
| `AI_MODEL_DENSE_UNITS`                          | `24`                                                              |
| `AI_MODEL_DENSE_UNITS_2`                        | `8`                                                               |
| `AI_MODEL_DROPOUT_RATE`                         | `0.2`                                                             |
| `AI_MODEL_USE_LAYER_NORM`                       | `true`                                                            |
| `AI_MODEL_AUTO_CLASS_WEIGHT`                    | `true`                                                            |
| `AI_MODEL_FOCAL_GAMMA` / `AI_MODEL_FOCAL_ALPHA` | `1.5` / `0.15`                                                    |
| `AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT`             | `3`                                                               |
| `AI_MODEL_LABEL_DEADZONE_PNL`                   | `0`                                                               |
| `AI_MODEL_LABEL_MODE`                           | `settlement_pnl`                                                  |
| `AI_MODEL_TRAIN_PRED_WIN_ONLY`                   | `false` (keep sequences where entry `aiPredWinProb >= threshold`) |
| `AI_MODEL_CALIBRATION_ENABLED`                  | `true`                                                            |
| `AI_MODEL_MIN_SETTLED_TRADES`                   | `400`                                                             |
| `AI_MODEL_SCHEDULED_TRAINING_ENABLED`           | `true`                                                            |
| `AI_MODEL_SCHEDULE_CRON`                        | `0 */6 * * *`                                                     |
| `AI_MODEL_CONFIDENCE_THRESHOLD`                 | `0.78`                                                            |
| `AI_MODEL_DECISION_MULTIPLIER`                  | `1`                                                               |
| `AI_TRAINING_SYNTHETIC_JSONL`                   | `none`                                                            |
| `AI_SPOT_ENTRY_CYCLE_BACKFILL`                  | `true`                                                            |

---

## Scripts (`functions/package.json`)

| Command                                   | Purpose                                                             |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `npm run build` / `build:watch`           | Compile TypeScript                                                  |
| `npm run test` / `test:watch`             | Vitest                                                              |
| `npm run serve` / `shell`                 | Local emulator / functions shell                                    |
| `npm run deploy` / `logs`                 | Deploy functions / stream logs                                      |
| `npm run analyze:trades`                  | Firestore trade analysis                                            |
| `npm run get:configs`                     | Dump global + per-market overrides                                  |
| `npm run reset:paper:trades`              | Reset paper-focused trade state script                              |
| `npm run backfill:paper:flag`             | Backfill `paperTrade` field                                         |
| `npm run dump:trades`                     | Dump trades JSON                                                    |
| `npm run fetch:kalshi:pnl`                | Pull account-side Kalshi P&L data                                   |
| `npm run reconcile:trade:pnl`             | Reconcile settled trade P&L rows                                    |
| `npm run train:gru`                       | Manual GRU training (metrics-only default; 5 iterations)            |
| `npm run train:gru -- --i=1 --save`       | Single run + promote to Storage / `bot/aiModel`                     |
| `npm run train:gru:tune`                  | Ten-iteration hyperparameter sweep (`run-gru-tuning-iterations.sh`) |
| `npm run train:gru:fp-grid`               | FP-focused training grid                                            |
| `npm run train:ablation`                  | Per-feature flip ablation                                           |
| `npm run backtest`                        | Firestore trade backtest on latest model                            |
| `npm run backfill:spot-entry`             | Backfill `entryRsi`, spot momentum, volume trend, ATR, EMA cross, and strike distance on trades |
| `./scripts/run-gru-train-and-backtest.sh` | Baseline env train + backtest                                       |

Every completed `train:gru` invocation writes a JSON snapshot under `functions/src/gru/reports/training/{M-D-YYYY}/{modelVersion}.json` when the payload includes a model version (US/Eastern date folder). Runs without a version fall back to `model-metrics-{H-MM}.json` in the same folder; a second run in the same minute gets `-2`, `-3`, … suffixes. With `--save`, the same payload is copied to `functions/latest-saved-model-metrics.json`. Each archive includes `trainingConfig` (resolved `AI_MODEL_*` + feature toggles + `envRestore`), per-run `runContexts` (seed, backend, data sources), and `restore` (model prefix + env map) so you can reproduce or re-promote a run.

---

## GRU module (`functions/src/gru/`)

Training, inference, backtest, and archived run reports live under `functions/src/gru/` (see also [`functions/src/gru/README.md`](../functions/src/gru/README.md)):

| Path | Purpose |
| ---- | ------- |
| `datasets/` | `training-data.ts`, `synthetic-trade-dataset.ts`, `synthetic-settled.jsonl` |
| `training/` | `features.ts`, `labels.ts`, `trainer.ts`, `training-config-snapshot.ts` |
| `models/` | `inference.ts`, `tf-runtime.ts`, `strike-preview.ts` |
| `evaluation/` | `backtest.ts`, `ai-gate.ts`, `loss-metrics.ts`, `tabular-baseline.ts` |
| `reports/backtesting/<M-D-YYYY>/<modelVersion>.json` | Backtest archives (`npm run backtest`) |
| `reports/training/<M-D-YYYY>/<modelVersion>.json` | Training archives (`npm run train:gru`) |

Cloud Storage artifacts (`ai-models/gru/runs/…`, `latest`) and `functions/latest-saved-model-metrics.json` are unchanged. See [WORKFLOW.md](./WORKFLOW.md) for ops commands.

---

## Source of truth

- Cycle dispatcher: `functions/src/bot/trading-engine.ts`
- Cycle handlers: `functions/src/bot/cycle/{full-cycle,idle-heavy,idle-minimal,mode-selector}.ts`
- Order placement / exits: `functions/src/bot/trade/{executor,exit-monitor}.ts`
- Settlement: `functions/src/bot/settlement/live-settlement.ts`
- Pre-trade gates: `functions/src/bot/policy/{risk,entry-hours,loss-streak-pause}.ts`
- Commands and schedules: `functions/src/index.ts`
- Firestore schema and override docs: `functions/src/persistence/firestore-persistence.ts`
- Env names/defaults: `functions/src/config/index.ts`

# Backend — Firebase Cloud Functions

The backend lives in `functions/` and runs on Firebase Cloud Functions (2nd gen, Node.js 22).
It owns market scanning, strategy execution, exits/settlements, risk enforcement, and persistence.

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

**`tradingEngine` inner loop** ([`functions/src/index.ts`](functions/src/index.ts)): each scheduled run executes **`runTradingCycle`** up to **`iterationsPerRun` (5)** times. After each iteration (except the last), the function sleeps so that **elapsed + sleep ≥ `SCAN_INTERVAL_MS`** (default 10s). That yields up to ~50s of trading activity per minute when each cycle is slow.

**Optional Kalshi app trade sync:** On the **first** iteration of a run, `runTradingCycle` may call `syncKalshiAppTradesFromApi` when `SYNC_KALSHI_APP_TRADES` is true and the min-interval throttle allows ([`functions/src/bot/trading-engine.ts`](functions/src/bot/trading-engine.ts)). This backfills Firestore `trades` from Portfolio fills for orders not created by the bot. The dashboard **`refresh_trades_from_kalshi`** command runs the manual sync (`ignoreConfig`) with the longer fills lookback, **market reconciliation** (same as below), **then settlement P&L reconcile** (`reconcileSettlementPnlAgainstMarkets` + finalize), sharing one per-request **`getMarketCached`** for both reconcile passes ([`functions/src/services/kalshi-external-trade-sync.ts`](functions/src/services/kalshi-external-trade-sync.ts), [`functions/src/services/settlement-pnl-reconcile.ts`](functions/src/services/settlement-pnl-reconcile.ts)). The legacy **`sync_kalshi_app_trades`** command still runs fills + market reconciliation only (no standalone settlement pass). **`reconcile_pnl`** runs settlement reconcile alone. For all manual paths: it merges buy-fill totals when an order id is already linked, and refreshes title / `marketCloseAt` / settlement from the Kalshi market API when placeholders (e.g. “Target Price: TBD”) resolve or the market finalizes. Trades in **`pending`** status are treated like **`open`/`partial`** for market reconciliation.

Key execution path per cycle:

1. Load state + overrides + positions.
2. Fetch/filter markets and orderbooks (unless restricted entry-hours path; see below).
3. Build price history; load **Coinbase**, **Polymarket**, and **recent trades** in parallel where applicable (see [Trading cycle performance](#trading-cycle-performance-and-latency)).
4. Evaluate strategies and execute entries.
5. Run exits and settlements.
6. Persist state (`saveState`) and Kalshi balance refresh in parallel when live; then risk/config/signals status writes.

**Restricted entry hours (idle mode):** If the current Eastern hour is listed in `DISABLED_ENTRY_HOURS_ET` **and** strict entry-hours mode is **off** (same rule as `resume`—strict mode uses in-strategy strike-distance gates instead), the cycle **skips the broad market scan and strategy execution**. On the **first** scheduler tick of each Eastern hour while blocked, it still loads trades, runs exits, settlements, loss-streak logic, and writes status (empty signals/scanned). **Later ticks in the same ET hour** skip the broad scan and exit monitor, but still run **settlements** (and loss-streak checks after settlement) when there are open positions or open trades, so markets that finalize after the first tick of the hour are not stuck until the next hour. `entryHoursHeavyIdleLastEtHour` on `bot/state` tracks which ET hour already ran the heavy pass. This differs from **manual pause**, which skips the entire cycle except syncing P&L and status.

---

## Trading cycle performance and latency

Implemented in [`functions/src/bot/trading-engine.ts`](functions/src/bot/trading-engine.ts):

- **Main path (full scan):** After `buildPriceHistoryMap`, **Coinbase spot map**, **Polymarket map**, and **`loadTradesForTradingCycle`** run concurrently (`Promise.all`). Helpers: `fetchCoinbaseSpotMapForFullCycle`, `fetchPolymarketMapForFullCycle`.
- **Entry-hours idle path (open positions only):** Coinbase and Polymarket fetches run in parallel; `fetchMarketCandidatesForTickers` loads each ticker’s market + orderbook with **`ENTRY_HOURS_IDLE_TICKER_FETCH_CONCURRENCY`** (default 4) via `mapWithConcurrency`.
- **Price history:** Per-ticker Firestore load/save uses **`PRICE_HISTORY_FIRESTORE_CONCURRENCY`** (default 8) and `mapWithConcurrency`.
- **End of cycle:** **`refreshKalshiBalanceIfLive`** (live only) runs in parallel with **`saveState`**; **`writeStatusDocs`** runs after both so `risk` status includes an up-to-date Kalshi balance.

**Live IOC orders** ([`functions/src/bot/executor.ts`](functions/src/bot/executor.ts)): directional buys use `immediate_or_cancel` with **`retry`** up to **`IOC_ORDER_MAX_ATTEMPTS`** (2), with exponential backoff between attempts. Retries run when the API throws or when the fill is below the minimum contracts threshold.

### Further optimizations (not implemented)

- Tune **`ORDERBOOK_MIN_INTERVAL_MS`** (default 120 ms) in [`functions/src/bot/scanner.ts`](functions/src/bot/scanner.ts) if Kalshi rate limits allow (fewer gaps between sequential orderbook fetches).
- Optional **bounded concurrency** for `getMarketOrderbook` (today: throttle + sequential) — higher throughput but easier to hit 429s.
- **Firebase / Cloud Functions:** **min instances** (or similar) to reduce cold-start tail latency — infrastructure setting, not app code.

---

## Core entry points

| File                                     | Purpose                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| `functions/src/index.ts`                 | Exports `tradingEngine`, `prunePriceHistoryDaily`, `trainLstmModel`, `commandHandler`, `onTradeCreatedPush`. |
| `functions/src/services/push-notifications.ts` | Trade-taken push filter, copy, Expo send ([PUSH_NOTIFICATIONS.md](./PUSH_NOTIFICATIONS.md)). |
| `functions/src/bot/`                     | Trading bot: cycle (`trading-engine`), execution (`executor`), exits (`exit-monitor`), `risk`, `scanner`, `strategies/`, entry hours, loss-streak pause, etc. |
| `functions/src/config/index.ts`          | Env/default source of truth + runtime override application.                |
| `functions/src/types/`                   | Shared domain types (`index.ts` barrel; split across `bot`, `state`, `trading`, …). |
| `functions/src/utils/`                   | Shared helpers: `logger` (Firebase-structured `createLogger`), `stable-json`, `pnl`, `ticker-display`, `retry`, …). |
| `functions/src/services/`                | External integrations: Kalshi SDK client, Coinbase, Polymarket, order/response helpers, app trade sync. |
| `functions/src/persistence/firestore-persistence.ts` | All Firestore reads/writes/deletes/pruning helpers.                        |

---

## Firestore model

| Collection     | Document                  | Notes                                                                                         |
| -------------- | ------------------------- | --------------------------------------------------------------------------------------------- |
| `bot`          | `state`                   | `PersistedState` (`paused`, `scanCount`, `paperBalance`, optional `paperTradeOverride`, etc.) |
| `bot`          | `risk`                    | `RiskStatus` snapshot for dashboard gauges                                                    |
| `bot`          | `config`                  | Runtime config mirror used by frontend                                                        |
| `bot`          | `configOverrides`         | Global dashboard overrides                                                                    |
| `bot`          | `configOverridesByMarket` | Per-market override map (`KXBTC`, `KXETH`, `KXSOL`, `KXXRP`, `KXDOGE`, `KXBNB`, `KXHYPE`, …)   |
| `bot`          | `signals`                 | Latest `signals` + `scannedMarkets`                                                           |
| `bot`          | `aiModel`                 | AI model status (`enabled`, `latest`, `lastError`)                                            |
| `trades`       | `{id}`                    | `TradeRecord` rows (including top-up/hedge rows)                                              |
| `positions`    | `{ticker}`                | Open aggregated position by ticker                                                            |
| `alerts`       | `{id}`                    | Alert feed rows                                                                               |
| `priceHistory` | `{ticker}`                | Recent snapshots plus `peakRoiPct`                                                            |
| `modelTrainingRuns` | `{runId}`            | Historical AI training run summaries (`valAuc`, `valLoss`, sample counts, model version)      |
| `bot/pushDevices/devices` | `{deviceId}`     | Expo push tokens for trade alerts ([PUSH_NOTIFICATIONS.md](./PUSH_NOTIFICATIONS.md))          |

---

## AI model: how it works and affects decisions

Implemented across:

- Training schedule + trigger: [`functions/src/index.ts`](functions/src/index.ts)
- Trainer + persistence: [`functions/src/ml/lstm-trainer.ts`](functions/src/ml/lstm-trainer.ts)
- Inference + model loading: [`functions/src/ml/lstm-inference.ts`](functions/src/ml/lstm-inference.ts)
- Trade gating behavior: [`functions/src/bot/executor.ts`](functions/src/bot/executor.ts)

### Training lifecycle

1. `trainLstmModel` runs on schedule (`AI_MODEL_SCHEDULE_CRON`) when `AI_MODEL_SCHEDULED_TRAINING_ENABLED` is true.
2. Trainer loads settled trades with non-null P&L, requires at least `AI_MODEL_MIN_SETTLED_TRADES`, builds sequence dataset, trains LSTM, and computes validation metrics.
3. Artifacts (`model.json`, `weights.bin`, `metadata.json`) are uploaded to Cloud Storage under:
   - versioned prefix: `ai-models/lstm/runs/{modelVersion}`
   - rolling latest prefix: `ai-models/lstm/latest`
4. Trainer writes:
   - latest status to `bot/aiModel`
   - per-run history row to `modelTrainingRuns/{runId}`

### Inference lifecycle

- During entry execution, `predictTradeOutcome(...)` is called before order placement.
- Inference reads `bot/aiModel.latest`, downloads latest model artifacts, builds the current sequence, and returns:
  - `aiPredWinProb`
  - `aiPredConfidence`
  - `aiPredLabel` (`win`/`loss`, thresholded by `AI_MODEL_CONFIDENCE_THRESHOLD`)
  - `aiModelVersion`, `aiPredAt`
- If model files are unavailable or inference fails, the code logs a warning and returns `null` (fail-open behavior).

### How it affects the bot

- In-band loss blocking is controlled by `aiModelBlockInBandLosses` (`config.aiModel.blockInBandLosses`, default off). `aiDecisionMultiplier` is independent.
- When enabled:
  - prediction label `loss` => the entry is skipped (no trade opened), and an info alert is emitted.
  - prediction missing (`null`) => trade flow continues (warn log only).
- On executed trades, AI prediction fields are persisted on `TradeRecord` for analysis.

---

## Command handler semantics

`commandHandler` accepts:

- `pause` / `resume`
- `reset_paper`
  - resets `bot/state` paper fields and counters
  - deletes `trades`, `positions`, `alerts`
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

- Settlement is position-level at market finalization, but **trade rows now receive allocated P&L**.
- When multiple open trades share a ticker, total realized P&L is allocated by trade cost share (with final rounding remainder applied to last row).
- This behavior is used both in normal settlement flow and reconciliation paths.

---

## Auto-pause controls

Loss-streak auto-pause is global and supports two triggers within a rolling window:

- loss count threshold (`LOSS_STREAK_MIN_LOSSES`)
- rolling loss amount threshold (`LOSS_STREAK_MAX_LOSS_AMOUNT`)

Optional auto-resume after N hours when paused **only** by loss-streak: `LOSS_STREAK_AUTO_RESUME_AFTER_HOURS` (default `0` = off; capped at 12 in config).

If either trigger is hit and auto-pause is enabled, the bot is paused and a critical alert is emitted.

---

## Current defaults (from `functions/src/config/index.ts`)

Defaults below match `optionalNum` / `optionalBool` fallbacks. Close-time window defaults for **`SHORT_TERM_MAX_CLOSE_HOURS`** and **`SHORT_TERM_MIN_CLOSE_MINUTES`** are seeded from [`functions/src/constants/fifteenMinuteScanner.ts`](functions/src/constants/fifteenMinuteScanner.ts) (currently **2** hours and **1** minute) unless overridden by env.

### Risk + signal (scanner filters)

| Variable                                     | Default                          |
| -------------------------------------------- | -------------------------------- |
| `MAX_POSITION_SIZE`                          | `50`                             |
| `MAX_OPEN_POSITIONS`                         | `7`                              |
| `DAILY_LOSS_LIMIT`                           | `500`                            |
| `TOTAL_CAPITAL_LIMIT`                        | `250`                            |
| `LOSS_STREAK_PAUSE_ENABLED`                  | `false`                          |
| `LOSS_STREAK_MIN_LOSSES`                     | `3`                              |
| `LOSS_STREAK_WINDOW_MINUTES`                 | `60`                             |
| `LOSS_STREAK_MAX_LOSS_AMOUNT`                | `50`                             |
| `LOSS_STREAK_AUTO_RESUME_AFTER_HOURS`        | `0`                              |
| `MIN_VOLUME`                                 | `25000`                          |
| `MIN_VOLUME_15M`                             | unset unless explicitly provided |
| `SHORT_TERM_MAX_CLOSE_HOURS`                 | `2` (from `FIFTEEN_MINUTE_SCANNER_DEFAULTS` unless env set) |
| `SHORT_TERM_MIN_CLOSE_MINUTES`               | `1`                              |
| `MIN_MINUTES_AFTER_OPEN`                     | `0`                              |
| `MIN_MINUTES_BEFORE_CLOSE`                   | `1`                              |
| `MAX_MINUTES_TO_CLOSE`                       | `16`                             |
| `COIN_FLIP_MAX_MID_DEVIATION`                | `0`                              |
| `DISABLED_ENTRY_HOURS_ET`                    | `[]`                             |
| `ENTRY_HOURS_STRICT_MODE_ENABLED`            | `false`                          |
| `ENTRY_HOURS_STRICT_MIN_STRIKE_DISTANCE_PCT` | `0.5`                            |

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
| `MOMENTUM_ALWAYS_OPEN_FAVORITE`                   | `false`  |
| `MOMENTUM_FAVORITE_RETRY_COOLDOWN_MS`             | `8000`   |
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
| `MOMENTUM_AUTO_STRIKE_DISTANCE`                   | `false`  |
| `MOMENTUM_AUTO_STRIKE_DISTANCE_ATR_MULT`          | `1`      |
| `MOMENTUM_SPOT_DISTANCE_WEIGHT`                   | `0.1`    |
| `MOMENTUM_SPOT_MOMENTUM_WEIGHT`                   | `0.05`   |
| `MOMENTUM_ATR_MAX_SKIP_MULTIPLE`                  | `0`      |
| `MOMENTUM_SPOT_CONFIRMATION_REQUIRED`             | `false`  |
| `MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY`               | `78`     |
| `MOMENTUM_VOLUME_MIN_TREND_FOR_ENTRY`             | `0.6`    |
| `MOMENTUM_EMA_CROSS_CONFIRM_ENABLED`              | `true`   |
| `MOMENTUM_POLY_SPREAD_WEIGHT`                     | `0.12`   |
| `MOMENTUM_POLY_MAX_DISAGREEMENT`                  | `0`      |
| `MOMENTUM_POLY_CONFIRMATION_REQUIRED`             | `false`  |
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

| Variable                         | Default                                                                 |
| -------------------------------- | ----------------------------------------------------------------------- |
| `PAPER_TRADE`                    | `false`                                                                 |
| `PAPER_INITIAL_BALANCE`          | `10000`                                                                 |
| `SCAN_INTERVAL_MS`               | `10000`                                                                 |
| `ORDERBOOK_MIN_INTERVAL_MS`      | `120`                                                                   |
| `ORDERBOOK_MAX_RETRIES`          | `12`                                                                    |
| `ORDERBOOK_RETRY_BASE_MS`        | `500`                                                                   |
| `CRYPTO_ONLY`                    | `true`                                                                  |
| `CRYPTO_EXCLUDE_EVENT_PREFIXES`  | `KXSOLAR`                                                               |
| `CRYPTO_EVENT_PREFIXES`          | `KXBTC`, `KXSOL`, `KXXRP`, `KXBNB`, `KXETH`, `KXDOGE` (comma env list)   |
| `CRYPTO_USE_SERIES_MARKET_FETCH` | `true`                                                                  |
| `CRYPTO_SERIES_TICKERS`          | `[]`                                                                    |
| `CRYPTO_INTRADAY_ONLY`           | `true`                                                                  |
| `CRYPTO_15M_ONLY`                | `true`                                                                  |
| `CRYPTO_EXCLUDE_TICKER_PREFIXES` | `[]` (optional comma list to exclude series/ticker prefixes)            |
| `SYNC_KALSHI_APP_TRADES`         | `false`                                                                 |
| `SYNC_KALSHI_APP_TRADES_LOOKBACK_HOURS` | `24`                                                              |
| `SYNC_KALSHI_APP_TRADES_MIN_INTERVAL_MS` | `0`                                                            |

### AI model

| Variable                             | Default      |
| ------------------------------------ | ------------ |
| `AI_MODEL_ENABLED`                   | `true`       |
| `AI_MODEL_SEQUENCE_LENGTH`           | `16`         |
| `AI_MODEL_VALIDATION_SPLIT`          | `0.25`       |
| `AI_MODEL_EPOCHS`                    | `12`         |
| `AI_MODEL_BATCH_SIZE`                | `32`         |
| `AI_MODEL_LEARNING_RATE`             | `0.001`      |
| `AI_MODEL_LSTM_UNITS`                | `24`         |
| `AI_MODEL_DENSE_UNITS`               | `12`         |
| `AI_MODEL_DROPOUT_RATE`              | `0.2`        |
| `AI_MODEL_AUTO_CLASS_WEIGHT`         | `false`      |
| `AI_MODEL_MIN_SETTLED_TRADES`        | `400`        |
| `AI_MODEL_SCHEDULED_TRAINING_ENABLED`| `true`       |
| `AI_MODEL_SCHEDULE_CRON`             | `0 */6 * * *`|
| `AI_MODEL_CONFIDENCE_LOWER_BOUND`    | `0.45`       |
| `AI_MODEL_CONFIDENCE_UPPER_BOUND`    | `0.95`       |
| `AI_MODEL_CONFIDENCE_THRESHOLD`      | `0.68`       |

---

## Scripts (`functions/package.json`)

| Command                       | Purpose                                         |
| ----------------------------- | ----------------------------------------------- |
| `npm run build` / `build:watch` | Compile TypeScript                            |
| `npm run test` / `test:watch` | Vitest                                          |
| `npm run serve` / `shell`     | Local emulator / functions shell                |
| `npm run deploy` / `logs`     | Deploy functions / stream logs                  |
| `npm run analyze:trades`      | Firestore trade analysis                        |
| `npm run get:configs`         | Dump global + per-market overrides              |
| `npm run reset:paper:trades`  | Reset paper-focused trade state script          |
| `npm run backfill:paper:flag` | Backfill `paperTrade` field                     |
| `npm run dump:trades`         | Dump trades JSON                                |
| `npm run fetch:kalshi:pnl`    | Pull account-side Kalshi P&L data               |
| `npm run reconcile:trade:pnl` | Reconcile settled trade P&L rows                |
| `npm run train:lstm`          | Run manual LSTM training script (metrics-only default) |
| `npm run train:lstm -- --save`| Run manual LSTM training and persist model artifacts; writes `functions/latest-saved-model-metrics.json` |

---

## Source of truth

- Runtime behavior: `functions/src/bot/trading-engine.ts`, `functions/src/bot/exit-monitor.ts`, `functions/src/bot/executor.ts`
- Commands and schedules: `functions/src/index.ts`
- Firestore schema and override docs: `functions/src/persistence/firestore-persistence.ts`
- Env names/defaults: `functions/src/config/index.ts`

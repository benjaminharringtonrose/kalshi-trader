# Backend — Firebase Cloud Functions

The trading backend runs as Firebase Cloud Functions (Node.js 20) in `functions/`.
It connects to Kalshi's REST API for market data and order execution, and uses
Firestore as its persistence layer and real-time bridge to the frontend.

---

## Architecture Overview

```
Cloud Scheduler
  ├─ tradingEngine (every 1 min, 5 inner iterations paced by SCAN_INTERVAL_MS, 120s timeout)
  │    ├── Load state + positions from Firestore
  │    ├── Fetch open markets from Kalshi
  │    ├── Filter by crypto prefix / close window / volume
  │    ├── Fetch orderbooks (throttled, retry on 429)
  │    ├── Build price history snapshots
  │    ├── Scan markets (evaluator — arb-style diagnostics)
  │    ├── Optional Coinbase spot map for enabled strategies
  │    ├── Run strategies (StrategyRegistry → custom)
  │    ├── Execute trades (paper or live FOK)
  │    ├── Check exits (time / reversal + optional hedge / stop / trail / take-profit)
  │    ├── Check settlements (finalized markets → P&L)
  │    └── Persist state, risk, config, signals, alerts
  │
  └─ prunePriceHistoryDaily (1:35 PM America/New_York — trim priceHistory to current Eastern day, delete empty docs)

commandHandler  (HTTPS callable from frontend)
  ├── pause / resume
  ├── reset_paper (clear trades, positions, alerts, reset balance)
  └── toggle_strategy
```

---

## Module Reference

### Entry Points

| File                            | Purpose                                                                                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`                  | Exports `tradingEngine`, `prunePriceHistoryDaily` (scheduled), and `commandHandler` (callable).                        |
| `src/scripts/analyze-trades.ts` | Offline CLI (`npm run analyze:trades`) — reads Firestore `trades` + `activityLogs`, prints performance + exit/hedge/settlement diagnostics, **`positionSizingRetro`** (counterfactual `edge` vs `trend_spread` contract counts from current config + entry context), writes JSON to `reports/`. Optional `ACTIVITY_LOGS_MAX`. |

### Core Engine

| File                    | Purpose                                                                                                                                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/trading-engine.ts` | Orchestrates a full bot cycle: markets → scan → strategies → execute → exits → settlements → persist.                                                                                                                                                                          |
| `src/scanner.ts`        | Kalshi market discovery, crypto/event filtering, close-time windows, volume/mid filters, orderbook fetch with throttling and 429 retry.                                                                                                                                        |
| `src/evaluator.ts`      | Per-market arb-style diagnostics: taker fee model, edge %, depth checks, time-to-close gates, minimum leg implied ask. Populates `ScannedMarket` for the dashboard.                                                                                                            |
| `src/executor.ts`       | Turns signals into paper or live orders. Handles directional (single-leg) and arb (dual-leg) modes. Persists trades and positions.                                                                                                                                             |
| `src/exit-monitor.ts`   | Monitors **single-sided** directional positions for exits: time deadline, reversal (with optional **late-game hedge** buy on the opposite leg), stop-loss, trailing stop, take-profit. Positions with contracts on **both** YES and NO ride to settlement (no exit sell loop). |
| `src/risk.ts`           | `RiskManager` class — enforces max open positions, per-trade cost caps, total capital limits, daily loss budget, paper balance tracking, daily reset.                                                                                                                          |

### Strategy System

| File                               | Purpose                                                                                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/strategies/registry.ts`       | `StrategyRegistry` — registers strategies, builds `StrategyContext` (including `spotDataMap`), merges signals with ticker deduplication.                                                                      |
| `src/strategies/ev-directional.ts` | `custom` strategy — EV-based directional signals from Kalshi book + optional Coinbase spot (ATR, strike distance, momentum). Filters: spread, depth, displacement, edge thresholds. The only active strategy. |
| `src/strategies/momentum-trend.ts` | Pure math on `PriceSnapshot[]` — computes `upStrength` / `downStrength` from consecutive implied-yes-ask steps. Used by strategy and exit monitor.                                                            |
| `src/strategies/types.ts`          | Strategy plugin contract: `Strategy` interface, `StrategySignal`, `TradeMode`, `TradeSide`, `takerFeePerContract`.                                                                                            |

### Infrastructure

| File                                | Purpose                                                                                                                                                              |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/config.ts`                     | Typed env-backed configuration with lazy `Proxy` singleton. Single source of truth for all env variable names and defaults.                                          |
| `src/types.ts`                      | Shared DTOs: `Signal`, `TradeRecord`, `OpenPosition`, `RiskStatus`, `RuntimeConfig`, `BotStatus`, `Alert`, `PriceSnapshot`, `ScannedMarket`, `ParsedOrderbook`, etc. |
| `src/firestore-persistence.ts`      | All Firestore CRUD: bot state, risk, config, signals, trades, positions, alerts, price history, activity logs, peak ROI.                                             |
| `src/kalshi-client.ts`              | Singleton Kalshi SDK configuration (`MarketApi`, `OrdersApi`, `PortfolioApi`).                                                                                       |
| `src/coinbase-service.ts`           | Optional Coinbase Advanced Trade REST: spot bid/ask, 1m candles, ATR and momentum per Kalshi asset prefix (`trading-engine` → `spotDataMap`).                        |
| `src/polymarket-service.ts`       | Optional Polymarket Gamma + public CLOB cross-check: heuristic match per Kalshi candidate (`trading-engine` → `polymarketMap`).                                      |
| `src/kalshi-response-validation.ts` | Runtime guards on Kalshi JSON responses — validates market, orderbook, and list responses.                                                                           |
| `src/activity-log.ts`               | `recordActivity`, `riskContext`, `signalContext` — append-only `activityLogs` for trade analytics (write failures are logged, not thrown).                            |
| `src/logger.ts`                     | Thin wrapper around `firebase-functions/logger` with component prefix.                                                                                               |

---

## Firestore Data Model

| Collection     | Document   | Shape                         | Notes                                                                                                                                                                                     |
| -------------- | ---------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bot`          | `state`    | `PersistedState`              | `paused`, `dailyNetRealizedPnl`, `lastResetDate`, `paperBalance`, `enabledStrategies`, `scanCount`, `lastScanAt`, `startedAt`                                                             |
| `bot`          | `risk`     | `RiskStatus`                  | Snapshot refreshed each cycle                                                                                                                                                             |
| `bot`          | `config`   | `RuntimeConfig`               | Denormalized tunables for dashboard display                                                                                                                                               |
| `bot`          | `signals`  | `{ signals, scannedMarkets }` | Latest cycle's signals and all scanned markets                                                                                                                                            |
| `trades`       | `{uuid}`   | `TradeRecord`                 | One doc per trade; queried `orderBy("createdAt", "desc")`. A **hedge** leg creates a second doc (`strategy: "hedge"`) for the same ticker while one `positions/{ticker}` holds both legs. |
| `positions`    | `{ticker}` | `OpenPosition`                | One doc per open market ticker                                                                                                                                                            |
| `alerts`       | `{uuid}`   | `Alert`                       | Severity-tagged messages                                                                                                                                                                  |
| `priceHistory` | `{ticker}` | `{ snapshots[] }`             | Last 20 price snapshots; also stores `peakRoiPct` for trailing exits                                                                                                                      |
| `activityLogs` | `{uuid}`   | `ActivityLogEntry`            | One row per meaningful event: entries, exits, hedges, settlements, arb outcomes. `context` holds risk snapshot + book metrics for analysis. Cleared on `reset_paper`.                    |

---

## Trading Cycle Detail

### 1. State & Risk Initialization

Load `bot/state` and all `positions/` docs from Firestore. Construct
`RiskManager` with current state, open positions, and config limits. If the
bot is paused, write status docs and return immediately.

### 2. Market Discovery

`fetchOpenMarkets()` calls the Kalshi Markets API. Results pass through
`tradeableMarketsForActiveStrategies()` which applies:

- Crypto prefix filters (`cryptoEventPrefixes`, `cryptoExcludeEventPrefixes`, `cryptoExcludeTickerPrefixes`)
- Intraday / 15-minute only filters
- Volume thresholds and close-time windows

### 3. Orderbook Fetch

`fetchOrderbooksForMarkets()` retrieves orderbooks for filtered markets.
Requests are throttled to respect rate limits (`orderbook.minIntervalMs`)
and retried on HTTP 429 with exponential backoff.

### 4. Price History

`buildPriceHistoryMap()` appends the current implied YES ask for each
candidate to Firestore `priceHistory/{ticker}`, trimmed to the last 20
snapshots. Returns an in-memory map for strategies and exits.

### 5. Evaluation (Scan)

`evaluateCandidate()` runs for each candidate, computing:

- Implied asks from best bids
- Taker fees (7% of `price × (1 - price)`)
- Edge % = `(1 - totalCostPerContract) × 100`
- Depth checks against position size
- Time-to-close gating (`minMinutesBeforeClose`, `maxMinutesToClose`)
- Minimum leg implied ask filter (`minLegImpliedAsk`)

Populates `ScannedMarket` for dashboard display. The evaluator's `Signal`
is not used for execution — only the strategy system drives orders.

### 6. Strategy Execution

`StrategyRegistry.evaluate()` runs enabled strategies (currently only
`custom`). Inputs include `spotDataMap` when Coinbase is enabled (see
`docs/STRATEGY.md`). The custom strategy:

- Applies spread, depth, displacement, time-to-close, and optional spot
  confirmation filters
- Computes an **EV-based edge** from adjusted win probability (book mid,
  depth, trend strength, optional spot/strike terms)
- Optionally uses **opening snipe** or **always-open-favorite** paths when enabled
- Emits directional signals with `suggestedPositionSize` (conviction + ATR scaling)

Each signal includes `tradeMode: "directional"`, `side: "yes" | "no"`,
`edgePct`, `entryReason`, and entry price bounds (`minEntryImpliedAsk` /
`maxEntryImpliedAsk`).

### 7. Order Execution

`executeTrade()` routes signals:

- **Directional**: Single FOK buy order on the chosen side
- **Arb** (legacy): Parallel YES + NO FOK buy orders; if one leg fails,
  attempts to cancel the filled leg — failure pauses the bot

Paper mode simulates execution with synthetic order IDs.

### 8. Exit Monitoring

`checkExits()` evaluates positions that are **directional only** (exactly one
of YES or NO has contracts). **Late-game hedge**: when a **reversal** would
trigger, the market is within `hedgeMaxMinutesToClose`, the position is
losing, and hedging is enabled, the monitor may place a **FOK buy on the
opposite side** sized to recover sunk cost (scaled by `hedgeSizeMultiplier`)
instead of selling. On success, the position is updated in Firestore and
skipped on future exit passes until settlement. If the hedge does not fill,
the normal **reversal** sell path runs.

| Reason            | Condition                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| **Time**          | Market closes within `closeDeadlineMinutes` **and** position is losing; winning positions near close ride to settlement (saves sell-side taker fee, settles at $1)                                                    |
| **Reversal**      | Adverse trend over a longer window, min hold time, net displacement + strength thresholds (after hedge attempt if applicable); see `EXIT_REVERSAL_*` |
| **Stop-loss**     | Unrealized loss exceeds `stopLossPct`                                                          |
| **Trailing stop** | ROI drops `trailingGivebackProfitPctPoints` from peak (armed after `trailingMinPeakProfitPct`) |
| **Take-profit**   | ROI exceeds `minProfitPct` (optionally with declining snapshots confirmation)                  |

### 9. Settlement

`checkSettlements()` queries Kalshi for each open position's market status.
Markets marked `finalized`, `determined`, or with a non-empty `result` are
treated as settled. P&L is **position-level**:

- `yes` result: `yesContracts * $1 - totalCost`
- `no` result: `noContracts * $1 - totalCost`

`totalCost` includes every leg (original entry plus any hedge buy). **All**
open `trades` documents for that ticker are marked `settled`; when there is
only one open trade, its `pnl` field is set to that aggregate P&L. When
multiple open trades exist (e.g. original + hedge), each is closed but
`pnl` is left `null` on those rows — the meaningful number is the single
alert and `recordSettlement()` call using the position P&L. The position
document is then deleted.

---

## Signal Flow

```
Kalshi Markets API
  │
  ▼
scanner.ts (filter, fetch orderbooks)
  │
  ├──▶ evaluator.ts ──▶ ScannedMarket[] (dashboard only)
  │
  └──▶ StrategyRegistry
         └──▶ custom strategy ──▶ StrategySignal[]
                                       │
                                       ▼
                                  executor.ts ──▶ Kalshi Orders API
                                       │
                                       ▼
                                  Firestore (trades, positions)
```

---

## Configuration Reference

All configuration is via environment variables in `functions/.env`. Defaults
are defined in `src/config.ts`.

### Credentials

| Variable                 | Default                                         | Description              |
| ------------------------ | ----------------------------------------------- | ------------------------ |
| `KALSHI_API_KEY`         | _(required)_                                    | Kalshi API key ID        |
| `KALSHI_PRIVATE_KEY_PEM` | _(optional)_                                    | RSA private key for auth |
| `KALSHI_BASE_URL`        | `https://api.elections.kalshi.com/trade-api/v2` | Kalshi API base URL      |

### Risk Management

| Variable              | Default | Description                        |
| --------------------- | ------- | ---------------------------------- |
| `MAX_POSITION_SIZE`   | `50`    | Max $ per position leg             |
| `MAX_OPEN_POSITIONS`  | `7`     | Max concurrent open positions      |
| `DAILY_LOSS_LIMIT`    | `10000` | Daily realized loss limit ($)      |
| `TOTAL_CAPITAL_LIMIT` | `10000` | Total capital deployment limit ($) |
| `LOSS_STREAK_PAUSE_ENABLED` | `false` | When true, pause the bot if enough settled losing trades occur within a rolling window |
| `LOSS_STREAK_MIN_LOSSES` | `3` | Minimum count of settled trades with negative P&amp;L in the window to trigger pause |
| `LOSS_STREAK_WINDOW_MINUTES` | `60` | Rolling window length (minutes) for loss-streak counting |

### Paper Trading

| Variable                | Default | Description                |
| ----------------------- | ------- | -------------------------- |
| `PAPER_TRADE`           | `false` | Enable paper trading mode  |
| `PAPER_INITIAL_BALANCE` | `10000` | Starting paper balance ($) |

### Entry Filters

| Variable                   | Default | Description                                                       |
| -------------------------- | ------- | ----------------------------------------------------------------- |
| `MIN_EDGE_PCT`             | `10`    | Minimum arb/scan edge % (raised from 3.5 based on trade analysis) |
| `MIN_VOLUME`               | `25000` | Minimum market contract volume                                    |
| `MIN_MINUTES_AFTER_OPEN`   | `5`     | Wait N minutes after market opens before entering                 |
| `MIN_MINUTES_BEFORE_CLOSE` | `2`     | Do not enter if fewer than N minutes until close                  |
| `MAX_MINUTES_TO_CLOSE`     | `15`    | Do not enter if more than N minutes until close (0 = no limit)    |
| `DISABLED_ENTRY_HOURS_ET`  | *(empty)* | Comma-separated ET clock hours (0-23) to block new entries (example: `0,17`; dashboard displays these as 12-hour AM/PM labels) |
| `ENTRY_HOURS_STRICT_MODE_ENABLED` | `false` | If true, toggled ET hours are no longer fully blocked; they use strict strike-distance gating instead |
| `ENTRY_HOURS_STRICT_MIN_STRIKE_DISTANCE_PCT` | `0.5` | Absolute min strike-distance threshold (% points) applied during toggled ET hours when strict mode is enabled |
| `MIN_LEG_IMPLIED_ASK`      | `0.55`  | Both implied asks must be ≥ this (filters cheap-tail risk)        |

### Momentum / Custom Strategy

| Variable                              | Default  | Description                                            |
| ------------------------------------- | -------- | ------------------------------------------------------ |
| `MOMENTUM_MIN_EDGE_PCT`               | `3`      | Minimum EV edge % for directional signals              |
| `MOMENTUM_MIN_ENTRY_IMPLIED_ASK`      | `0.55`   | Minimum entry price for directional trades             |
| `MOMENTUM_MAX_ENTRY_IMPLIED_ASK`      | `0.88`   | Maximum entry price for directional trades             |
| `MOMENTUM_MIN_SNAPSHOTS`              | `5`      | Snapshots needed before trend signal                   |
| `MOMENTUM_MIN_TREND_STRENGTH`         | `0.6`    | Trend strength threshold (0–1)                         |
| `MOMENTUM_MIN_PRICE_MOVE`             | `0.001`  | Minimum price delta to count as a move                 |
| `MOMENTUM_MIN_COUNTERPARTY_DEPTH`     | `12`     | Minimum contracts on the other side                    |
| `MOMENTUM_MAX_SPREAD`                 | `0.06`   | Skip if YES/NO implied spread too wide                 |
| `MOMENTUM_DEPTH_WEIGHT`               | `0.05`   | Book depth asymmetry weight in EV model                |
| `MOMENTUM_MIN_DISPLACEMENT`           | `0.01`   | Min net price displacement over trend window           |
| `MOMENTUM_PROB_BOOST_PER_STRENGTH`    | `0.15`   | Per-unit trend strength → probability shift            |
| `MOMENTUM_MIN_POSITION_SIZE`          | `20`     | Floor for conviction-based position sizing ($)         |
| `MOMENTUM_LOSS_COOLDOWN_MS`           | `120000` | After a settled loss, block new buys **same prefix + same side** for this many ms (opposite side OK)            |
| `MOMENTUM_OPENING_SNIPE_ENABLED`      | `false`  | Opening snipe on first snapshot                        |
| `MOMENTUM_OPENING_MIN_DOMINANCE`      | `0.02`   | Min price dominance for snipe / favorite path          |
| `MOMENTUM_ALWAYS_OPEN_FAVORITE`       | `false`  | Always buy the dominant side (with cooldown)           |
| `MOMENTUM_FAVORITE_RETRY_COOLDOWN_MS` | `8000`   | Cooldown between favorite retries per ticker           |
| `MOMENTUM_LOOSE_LISTING_FILTER`       | `true`   | Looser volume gate for listings                        |
| `MOMENTUM_SPOT_DISTANCE_WEIGHT`       | `0.1`    | Strike-distance term (needs Coinbase + `floor_strike`) |
| `MOMENTUM_SPOT_MOMENTUM_WEIGHT`       | `0.05`   | Spot momentum alignment term                           |
| `MOMENTUM_ATR_MAX_SKIP_MULTIPLE`      | `0`      | Skip entry if relative ATR too high (0 = off)          |
| `MOMENTUM_SPOT_CONFIRMATION_REQUIRED` | `false`  | Require spot momentum sign to match side               |

### Exit Rules

| Variable                          | Default | Description                                                   |
| --------------------------------- | ------- | ------------------------------------------------------------- |
| `EXIT_MONITOR_ENABLED`            | `true`  | Enable exit monitoring                                        |
| `EXIT_MIN_PROFIT_PCT`             | `1.5`   | Take-profit threshold (%)                                     |
| `EXIT_TP_DECLINING_SNAPSHOTS`     | `4`     | Consecutive declining snapshots to confirm take-profit        |
| `EXIT_TRAIL_GIVEBACK_PCT_POINTS`  | `5`     | Trailing stop giveback from peak (percentage points)          |
| `EXIT_TRAIL_MIN_PEAK_PROFIT_PCT`  | `2`     | Minimum peak ROI to arm trailing stop (%)                     |
| `EXIT_STOP_LOSS_PCT`              | `18`    | Stop-loss threshold (%)                                       |
| `EXIT_CLOSE_DEADLINE_MINUTES`     | `3`     | Force exit N minutes before market close                      |
| `EXIT_REVERSAL_EXIT_ENABLED`      | `true`  | Enable trend reversal exits                                   |
| `EXIT_REVERSAL_MIN_SNAPSHOTS`     | `8`     | Snapshots in window for reversal (longer = slower to trigger) |
| `EXIT_REVERSAL_TREND_STRENGTH`    | `0.72`  | Fraction of steps adverse to held side (higher = stricter)    |
| `EXIT_REVERSAL_MIN_HOLD_MS`       | `120000`| Min ms position must be open before reversal can fire; `0` = off |
| `EXIT_REVERSAL_MIN_DISPLACEMENT`  | `0.012` | Min net implied-YES move over window against you (`0` = off)  |
| `EXIT_REVERSAL_MIN_PRICE_MOVE`    | `0.002` | Min tick on implied YES to count as a step (exit-only)        |
| `EXIT_HEDGE_ENABLED`              | `true`  | On reversal near close, try opposite-side buy instead of sell |
| `EXIT_HEDGE_MAX_MINUTES_TO_CLOSE` | `5`     | Hedge only when market closes within this many minutes        |
| `EXIT_HEDGE_SIZE_MULTIPLIER`      | `1.5`   | Scale hedge size above break-even contracts                   |

### Coinbase (optional spot data)

| Variable              | Default                 | Description               |
| --------------------- | ----------------------- | ------------------------- |
| `COINBASE_API_KEY`    | _(empty)_               | Advanced Trade API key    |
| `COINBASE_API_SECRET` | _(empty)_               | Advanced Trade API secret |
| `COINBASE_ENABLED`    | `true` if both keys set | Master switch             |

### Polymarket (optional cross-check)

| Variable                     | Default                                      | Description                                                                 |
| ---------------------------- | -------------------------------------------- | --------------------------------------------------------------------------- |
| `POLY_MARKET_API_KEY`        | _(empty)_                                    | L2 API key (loaded for future use; current path uses public Gamma + CLOB) |
| `POLY_MARKET_API_SECRET`     | _(empty)_                                    | L2 API secret                                                               |
| `POLY_MARKET_PASSPHRASE`     | _(empty)_                                    | L2 passphrase                                                               |
| `POLY_MARKET_ENABLED`        | `true` if all three set                      | Master switch                                                               |
| `POLY_MARKET_GAMMA_MAX`      | `400`                                        | Max Gamma markets fetched per cycle                                         |
| `POLY_MARKET_MAX_CLOSE_DELTA_HOURS` | `0`                                   | Hours between Kalshi close and Poly end; `0` = no filter                    |
| `POLY_MARKET_MIN_LIQUIDITY`  | `0`                                          | Minimum Gamma liquidity when present                                        |
| `POLY_MARKET_PREFER_CLOB_MID`| `true`                                       | Prefer CLOB book mid over Gamma outcome prices                              |
| `MOMENTUM_POLY_SPREAD_WEIGHT`| `0.12`                                       | EV adjustment from Poly vs Kalshi YES mid gap                               |
| `MOMENTUM_POLY_MAX_DISAGREEMENT` | `0`                                    | Skip if gap exceeds; `0` = off                                              |
| `MOMENTUM_POLY_CONFIRMATION_REQUIRED` | `false`                             | Require Poly mid aligned with side vs Kalshi mid                            |

Implementation: `functions/src/polymarket-service.ts`, wired in `trading-engine.ts` into `StrategyContext.polymarketMap`. See `docs/STRATEGY.md` §1.3 and §4.2.

### Market Filters

| Variable                         | Default           | Description                             |
| -------------------------------- | ----------------- | --------------------------------------- |
| `CRYPTO_ONLY`                    | `true`            | Only trade crypto markets               |
| `CRYPTO_15M_ONLY`                | `true`            | Only 15-minute crypto markets           |
| `CRYPTO_INTRADAY_ONLY`           | `true`            | Only intraday events                    |
| `CRYPTO_EXCLUDE_TICKER_PREFIXES` | `KXHYPE`          | Comma-separated ticker prefixes to skip |
| `CRYPTO_EXCLUDE_EVENT_PREFIXES`  | `KXSOLAR`         | Comma-separated event prefixes to skip  |
| `CRYPTO_EVENT_PREFIXES`          | `KXBTC,KXETH,...` | Allowed crypto event prefixes           |

### Operational

| Variable                    | Default | Description                               |
| --------------------------- | ------- | ----------------------------------------- |
| `SCAN_INTERVAL_MS`          | `10000` | Delay between inner cycle iterations (ms) |
| `ORDERBOOK_MIN_INTERVAL_MS` | `120`   | Minimum ms between orderbook API calls    |
| `ORDERBOOK_MAX_RETRIES`     | `12`    | Max retries on 429                        |
| `ORDERBOOK_RETRY_BASE_MS`   | `500`   | Base delay for exponential backoff        |

`prunePriceHistoryDaily` is not env-configured; schedule is fixed in
`src/index.ts` (1:35 PM `America/New_York`). `prunePriceHistoryToEasternToday`
normalizes snapshot timestamps (ms, ISO string, or Firestore `Timestamp`),
keeps only rows in the current Eastern calendar day, **deletes** documents
that have no snapshots left, and rewrites remaining rows with numeric
timestamps. See `firestore-persistence.ts`.

---

## Scripts

| Command                  | Description                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `npm run build`          | Compile TypeScript (`src/` → `lib/`)                                                      |
| `npm run build:watch`    | Watch mode compilation                                                                    |
| `npm run serve`          | Build + start Firebase emulators (functions only)                                         |
| `npm run deploy`         | Deploy Cloud Functions to Firebase                                                        |
| `npm run logs`           | Stream Cloud Functions logs                                                               |
| `npm run analyze:trades` | Build + run trade analysis report (`trades` + `activityLogs` → `reports/trade-analysis.json`; includes `positionSizingRetro`; env `ACTIVITY_LOGS_MAX`). Does **not** require `KALSHI_API_KEY` (sizing retro uses `tradeAnalysisSizingFromEnv()`); still needs Firebase credentials to read Firestore. |

---

## Taker Fee Model

The fee calculation mirrors Kalshi's actual formula:

```
fee = ceil(0.07 × price × (1 - price) × 100) / 100
```

This yields ~1.75¢ per contract at price 0.50, declining toward 0 at
extremes (0.0 and 1.0). Fees are computed per-leg and included in edge
calculations and P&L tracking.

---

## Adding a New Strategy

1. Create `src/strategies/my-strategy.ts` implementing the `Strategy` interface
   from `strategies/types.ts` (`evaluate(ctx: StrategyContext)`).
   ```typescript
   export const myStrategy: Strategy = {
     id: "my_strategy",
     name: "My Strategy",
     description: "...",
     evaluate(ctx: StrategyContext) {
       // Return StrategySignal[] — ctx includes spotDataMap, recentTrades, etc.
     },
   };
   ```
2. Register it in `src/strategies/registry.ts` by adding it to `ALL_STRATEGIES`.
3. Enable it by including `"my_strategy"` in the `enabledStrategies` array
   in Firestore `bot/state`, or via the `toggle_strategy` command.

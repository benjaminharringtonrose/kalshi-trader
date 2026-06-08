# Strategy Reference

This document describes the active strategy and exit logic in:

- [`functions/src/bot/strategies/ev-directional.ts`](../functions/src/bot/strategies/ev-directional.ts)
- [`functions/src/bot/trade/executor.ts`](../functions/src/bot/trade/executor.ts)
- [`functions/src/bot/trade/exit-monitor.ts`](../functions/src/bot/trade/exit-monitor.ts)

It is driven by the **full** cycle mode in [`functions/src/bot/cycle/full-cycle.ts`](../functions/src/bot/cycle/full-cycle.ts). See [TRADE_DECISION_FLOW.md](./TRADE_DECISION_FLOW.md) for cycle-mode dispatch and [ENTRY_LOGIC_FLOW.md](./ENTRY_LOGIC_FLOW.md) for the per-candidate entry pipeline.

---

## End-to-End Decision Flow

```mermaid
flowchart LR
  S[market/scanner<br/>filters + orderbooks] --> H[priceHistoryMap]
  H --> P[Promise.all<br/>Coinbase spot + loadTrades]
  P --> R[strategies/registry<br/>StrategyRegistry.evaluate]
  R --> E[trade/executor<br/>IOC + retry]
  E --> X[trade/exit-monitor<br/>time / reversal / TP / CL / stop / trail]
  X --> ST[settlement/live-settlement<br/>open → settled with per-trade P&L]
  ST --> PS[services/firestore-service<br/>updateTradesBatch]
```

---

## 1) Entry Pipeline

### 1.1 Market filtering (scanner layer)

Primary gates are driven by `config.signal` + `config.markets`:
- crypto-only and prefix include/exclude lists
- intraday / 15m-only gating
- close-time window: **`shortTermMinCloseMinutes`** / **`shortTermMaxCloseHours`** (earliest/latest close relative to now), plus **`minMinutesBeforeClose`** and **`maxMinutesToClose`** for entry timing within the 15m window
- volume thresholds (`MIN_VOLUME`, optional `MIN_VOLUME_15M`)
- binary-market eligibility

### 1.2 Strategy context inputs

`StrategyContext` includes:
- candidates + parsed orderbooks
- open positions
- recent trades
- per-ticker `priceHistoryMap`
- optional `spotDataMap` (Coinbase)
- per-market override map from Firestore
- scan count

### 1.3 EV directional model

For each candidate, the strategy:
1. derives implied asks and spread/depth metrics
2. computes trend from implied-YES history (`impliedYesTrendStrength`)
3. optionally enriches with Coinbase spot features:
   - strike distance term
   - spot momentum alignment
   - RSI exhaustion, EMA cross, volume trend filters
4. picks **YES** or **NO**:
   - **default (legacy):** trend-first leg pick, then per-side gates
   - **dual-leg mode** (`MOMENTUM_DUAL_LEG_EDGE_ENABLED` / dashboard toggle): `scoreLegCandidate` on both legs → `pickBestLeg` (max `edgePct`)
5. computes adjusted probability and EV edge for the chosen side
6. emits directional signal when edge + execution filters pass

### 1.4 Active entry gates

Core gates (before signal build):
- position/open checks + top-up handling
- market-open age and time-to-close checks
- per-side loss cooldown by asset prefix
- spread controls:
  - combined spread (`MOMENTUM_MAX_SPREAD`)
  - optional directional spread (`MOMENTUM_MAX_DIRECTIONAL_SPREAD`)
- displacement + trend strength thresholds
- optional strike-distance gates
- optional spot confirmation
- high-edge early-cycle defer branch

Special entry paths:
- opening snipe path (`MOMENTUM_OPENING_SNIPE_ENABLED`)
- top-up path (`MOMENTUM_TOP_UP_*`)
- dual-leg edge pick (`MOMENTUM_DUAL_LEG_EDGE_ENABLED`, default off; per-asset in Controls → Entry Guards)

### 1.5 Position sizing

Signal sizing uses:
- floor: `MOMENTUM_MIN_POSITION_SIZE`
- cap: `MAX_POSITION_SIZE` (or per-market override)
- mode:
  - `edge` (default)
  - `trend_spread`

Signals include `suggestedPositionSize`, used by execution.

---

## 2) Execution Mechanics

Execution is in [`functions/src/bot/trade/executor.ts`](../functions/src/bot/trade/executor.ts).

### Directional orders

- Mode: **immediate-or-cancel** buy orders (`time_in_force: immediate_or_cancel`), not FOK.
- **`retry`** ([`functions/src/utils/retry.ts`](../functions/src/utils/retry.ts)) wraps `createOrder` with **`IOC_ORDER_MAX_ATTEMPTS`** (currently **2** in [`trade/executor.ts`](../functions/src/bot/trade/executor.ts)), exponential backoff (`baseDelayMs` 500), and optional `shouldAccept`: fill count must be at least **`min(5, requestedContracts)`** (see `IOC_MIN_FILLED_CONTRACTS`).
- A new attempt runs if the API **throws** or if the returned order fails **`shouldAccept`** (e.g. partial/zero fill). There is no separate "probe" order beyond these attempts.
- Position and trade rows are persisted on accepted fills.
- In paper mode, fills are simulated with synthetic IDs.
- The **AI sequence tail** for `predictTradeOutcome` is **preloaded once per cycle** by `cycle/full-cycle.ts` and passed in as `aiPriorTradesOverride`. The executor only falls back to per-signal `loadTradeTailForAiSequence` when called standalone (e.g. from tests).

### Legacy arb mode

Arb code path still exists for dual-leg signals but active strategy emits directional signals.

---

## 3) Exit Logic

Exit checks are in [`functions/src/bot/trade/exit-monitor.ts`](../functions/src/bot/trade/exit-monitor.ts) and apply only to single-sided positions. If a position holds both legs (after hedge), it rides to settlement.

Evaluation order:
1. time exit near close (losers only; with spot-based suppression)
2. reversal exit logic
3. early take-profit (`early_take_profit`)
4. early cut-loss (`early_cut_loss`)
5. stop loss
6. trailing stop
7. take-profit

### 3.1 Near-close behavior

- Winning positions near close are typically held to settlement.
- Losing positions can be force-exited unless spot confirms side or proximity-to-strike guard suppresses exit.

### 3.2 Reversal and hedge branch

Reversal requires min hold, trend/adverse-displacement thresholds, and optional spot suppression checks.

When reversal fires and market is close to expiry:
- if hedge enabled + losing + still directional, engine may place opposite-side hedge buy
- hedge sizing targets break-even recovery scaled by `EXIT_HEDGE_SIZE_MULTIPLIER`
- on hedge fill, position is converted to both-sided and excluded from further sell-loop exits

### 3.3 Settlement and P&L writes

Settlement is owned by [`bot/settlement/live-settlement.ts`](../functions/src/bot/settlement/live-settlement.ts):

- For every open `RiskManager` position whose Kalshi market has finalized to a binary `yes`/`no` result, `checkSettlements` transitions all still-open trades on that ticker → `settled`.
- **P&L is computed per trade**, not allocated by cost share. The math is:
  1. **Fills-based** when fills are present on the row (`pnlFromTradeFills` in [`services/settlement-pnl-strategy.ts`](../functions/src/services/settlement-pnl-strategy.ts)).
  2. **Stored contracts × result** when only the row's `yesContracts`/`noContracts`/`totalCost` are known (`computeTradeSettlementPnl`).
  3. **Inferred hold-to-expiry** as a last resort.
- The position doc is `deletePosition`-d after the ticker settles.
- All trade rows for a ticker flush in **one `updateTradesBatch`** (no N+1 round-trips).
- A sanity-check compares the bot's per-trade P&L sum against Kalshi's ticker total (`fetchRealSettlementPnl`) and logs a warning on mismatch (off-by-fees is normal).
- Defensive null-PnL backfill (rows that are `settled` but `pnl == null` from older code paths) is delegated to `reconcileSettlementPnlAgainstMarkets` ([`services/settlement-pnl-reconcile.ts`](../functions/src/services/settlement-pnl-reconcile.ts)). The engine no longer carries its own copy.

This replaces the prior cost-share allocation logic, which produced large per-row P&L errors when a single ticker had mixed YES/NO trades.

---

## 4) Current Defaults (Strategy/Exit relevant)

Values below are from `functions/src/config/index.ts`.

### Strategy model defaults

| Variable | Default |
| --- | --- |
| `MOMENTUM_MIN_SNAPSHOTS` | `4` |
| `MOMENTUM_MIN_TREND_STRENGTH` | `0.6` |
| `MOMENTUM_MIN_PRICE_MOVE` | `0.001` |
| `MOMENTUM_MIN_EDGE_PCT` | `3` |
| `MOMENTUM_MIN_ENTRY_IMPLIED_ASK` | `0.55` |
| `MOMENTUM_MAX_ENTRY_IMPLIED_ASK` | `0.88` |
| `MOMENTUM_MAX_SPREAD` | `0.06` |
| `MOMENTUM_MAX_DIRECTIONAL_SPREAD` | `0` |
| `MOMENTUM_MIN_DISPLACEMENT` | `0.005` |
| `MOMENTUM_MIN_COUNTERPARTY_DEPTH` | `8` |
| `MOMENTUM_MIN_POSITION_SIZE` | `20` |
| `MOMENTUM_POSITION_SIZING_MODE` | `edge` |
| `MOMENTUM_POSITION_SIZING_TREND_WEIGHT` | `0.5` |
| `MOMENTUM_POSITION_SIZING_SPREAD_REF` | `0.15` |

### Spot/feature defaults

| Variable | Default |
| --- | --- |
| `MOMENTUM_MIN_STRIKE_DISTANCE_PCT` | `0.2` |
| `MOMENTUM_SPOT_DISTANCE_WEIGHT` | `0.1` |
| `MOMENTUM_SPOT_MOMENTUM_WEIGHT` | `0.05` |
| `MOMENTUM_SPOT_CONFIRMATION_REQUIRED` | `false` |
| `MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY` | `78` (non-15m YES and NO) |
| `MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY_15M_YES` | `72` (YES on `*15M*` tickers only; **global** in Controls → RSI EXHAUSTION GATE; requires gate enabled) |
| `MOMENTUM_VOLUME_MIN_TREND_FOR_ENTRY` | `0.6` |
| `MOMENTUM_EMA_CROSS_CONFIRM_ENABLED` | `true` |

### Top-up, defer, and alternate path defaults

| Variable | Default |
| --- | --- |
| `MOMENTUM_OPENING_SNIPE_ENABLED` | `true` |
| `MOMENTUM_OPENING_MIN_DOMINANCE` | `0.05` |
| `MOMENTUM_TOP_UP_ENABLED` | `true` |
| `MOMENTUM_TOP_UP_COOLDOWN_MS` | `60000` |
| `MOMENTUM_TOP_UP_MIN_CYCLES_SINCE_OPEN` | `3` |
| `MOMENTUM_TOP_UP_MIN_MS_SINCE_FIRST_OPEN` | `300000` |
| `MOMENTUM_TOP_UP_MAX_COUNT` | `1` |
| `MOMENTUM_TOP_UP_EDGE_MULTIPLIER` | `1.3` |
| `MOMENTUM_TOP_UP_TREND_MULTIPLIER` | `1.5` |
| `MOMENTUM_TOP_UP_MAX_MINUTES_TO_CLOSE` | `10` |
| `MOMENTUM_TOP_UP_MIN_SPOT_VS_STRIKE_PCT` | `0.15` |
| `MOMENTUM_HIGH_EDGE_DEFER_ENABLED` | `true` |
| `MOMENTUM_HIGH_EDGE_DEFER_MIN_EDGE_PCT` | `20` |
| `MOMENTUM_HIGH_EDGE_DEFER_MAX_MARKET_AGE_MINUTES` | `1` |
| `MOMENTUM_HIGH_EDGE_DEFER_MIN_SPREAD` | `0.04` |
| `MOMENTUM_HIGH_EDGE_DEFER_THIN_HISTORY_EXTRA` | `0` |
| `MOMENTUM_DUAL_LEG_EDGE_ENABLED` | `false` (main path: score both legs, pick max edge) |
| `MOMENTUM_LOSS_COOLDOWN_MS` | `120000` |

### Exit defaults

| Variable | Default |
| --- | --- |
| `EXIT_MONITOR_ENABLED` | `true` |
| `EXIT_MIN_PROFIT_PCT` | `0` |
| `EXIT_TP_DECLINING_SNAPSHOTS` | `4` |
| `EXIT_TRAIL_GIVEBACK_PCT_POINTS` | `0` |
| `EXIT_TRAIL_MIN_PEAK_PROFIT_PCT` | `2` |
| `EXIT_CLOSE_DEADLINE_MINUTES` | `3` |
| `EXIT_STOP_LOSS_PCT` | `18` |
| `EXIT_STOP_LOSS_SPOT_PROXIMITY_PCT` | `0.5` |
| `EXIT_REVERSAL_EXIT_ENABLED` | `true` |
| `EXIT_REVERSAL_MIN_SNAPSHOTS` | `8` |
| `EXIT_REVERSAL_TREND_STRENGTH` | `0.72` |
| `EXIT_REVERSAL_MIN_HOLD_MS` | `120000` |
| `EXIT_REVERSAL_MIN_DISPLACEMENT` | `0.012` |
| `EXIT_REVERSAL_MIN_PRICE_MOVE` | `0.002` |
| `EXIT_HEDGE_ENABLED` | `true` |
| `EXIT_HEDGE_MAX_MINUTES_TO_CLOSE` | `5` |
| `EXIT_HEDGE_SIZE_MULTIPLIER` | `1.5` |
| `EXIT_EARLY_TP_ENABLED` | `true` |
| `EXIT_EARLY_TP_PRICE` | `0.95` |
| `EXIT_EARLY_TP_MIN_MINUTES_LEFT` | `8` |
| `EXIT_EARLY_TP_MAX_SPOT_DISTANCE_PCT` | `0.03` |
| `EXIT_EARLY_CL_ENABLED` | `false` |
| `EXIT_EARLY_CL_PRICE` | `0.09` |
| `EXIT_EARLY_CL_MIN_MINUTES_LEFT` | `9` |

---

## 5) Key Source Files

- `functions/src/bot/strategies/ev-directional.ts`
- `functions/src/bot/strategies/momentum-trend.ts`
- `functions/src/bot/strategies/registry.ts`
- `functions/src/bot/market/scanner.ts`
- `functions/src/bot/trade/executor.ts`
- `functions/src/bot/trade/exit-monitor.ts`
- `functions/src/bot/settlement/live-settlement.ts`
- `functions/src/services/settlement-pnl-strategy.ts` (per-trade P&L math)
- `functions/src/services/settlement-pnl-reconcile.ts` (null-PnL backfill)
- `functions/src/config/index.ts`

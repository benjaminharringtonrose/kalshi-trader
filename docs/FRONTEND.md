# Frontend — Expo Dashboard

The UI lives in `app/` (Expo, React Native + web).  
It is a Firestore-driven operations dashboard plus a live Coinbase ticker panel.

---

## Architecture

```text
Firestore listeners (bot/trades/positions/signals/alerts)
  -> Redux slices
  -> Dashboard components

Coinbase websocket (public ticker)
  -> cryptoPrices slice
  -> CryptoPrices component

RTK Query command API
  -> Firebase callable function (commandHandler)
```

Main screen: `app/app/index.tsx`.

---

## Data Flow

### Firestore sync (`app/hooks/useFirestoreSync.ts`)

Subscriptions:
- `bot/state` -> `botSlice.setStatus` + connection flag
- `bot/risk` -> `botSlice.setRisk` (with fallback retention during brief listener gaps)
- `bot/config` -> `botSlice.setConfig`
- `trades` (ordered by `createdAt desc`) -> `tradesSlice.setTrades`
- `positions` -> `positionsSlice.setPositions`
- `bot/signals` -> `signalsSlice.setSignalsAndScanned`
- `alerts` (ordered by `timestamp desc`, `limit(200)`) -> `alertsSlice.setAlerts`

### Coinbase live feed (`app/hooks/useCoinbaseTicker.ts`)

- Connects to `wss://ws-feed.exchange.coinbase.com`
- Subscribes to `ticker` channel for configured product IDs
- Updates `cryptoPricesSlice` on each message
- Uses exponential reconnect backoff up to 30s

---

## Store Layout

`app/store/store.ts` reducers:
- `bot`
- `trades`
- `positions`
- `signals`
- `alerts`
- `cryptoPrices`
- `commandsApi` (RTK Query)

---

## Command Surface

Frontend calls `commandHandler` through `app/store/commandsApi.ts`.

Supported commands:
- `pause`
- `resume`
- `reset_paper`
- `toggle_strategy`
- `toggle_paper`
- `update_config`
- `reconcile_pnl`

`update_config` supports:
- global scope
- per-market scope (`KXBTC`, `KXETH`, `KXSOL`, `KXXRP`, `KXDOGE`, `KXBNB`)
- override payload including risk, momentum, entry-hour, top-up, early-exit, loss-streak, spread, and sizing controls.

---

## Component Map

Rendered on dashboard (in order):
- `StatusBar`
- `StrategyPanel`
- `PnlChart`
- `RiskGauge`
- `ControlsDashboard`
- `CryptoPrices`
- `TradeBlotter`
- `SignalFeed`
- `AlertFeed`

### `StatusBar`

- Shows connectivity, paused/running state, paper/live badge, scan stats.
- Can issue `pause`/`resume`, `reset_paper`, and `toggle_paper`.
- Uses `paperTradeOverride` when present to avoid waiting for config refresh.

### `ControlsDashboard`

- Exposes runtime config controls by category.
- Supports global vs market-scoped overrides.
- Includes:
  - loss-streak controls, including rolling loss amount (`lossStreakMaxLossAmount`)
  - entry-hour controls (`disabledEntryHoursEt`, strict-mode options)
  - spread/displacement/trend/sizing controls
  - top-up and high-edge defer controls
  - early TP / early CL controls
- Mobile behavior:
  - lock button stays right-aligned in header row
  - scope chips render on a separate wrapped line
  - small viewport variant right-justifies chips

### `PnlChart`

- Uses `react-native-gifted-charts`.
- Builds two cumulative series from settled trades:
  - today (UTC day)
  - all-time (full settled history)
- Range buttons: `1H`, `3H`, `6H`, `12H`, `ALL`.
- `ALL` displays full historical series (not day-limited).

### `CryptoPrices`

- Displays live spot cards for configured assets.
- Highlights symbols with current open exposure.
- Uses open trade title parsing to show strike-relative distance when available.

### `TradeBlotter`

- Shows open/partial and settled trades.
- Includes `Reconcile P&L` action (`reconcile_pnl` command).

### `AlertFeed`

- Renders alerts with frontend severity color mapping:
  - `info` -> blue
  - `warning` -> amber
  - `error` -> red
  - `success` -> green

---

## Shared Frontend Types

`app/lib/types.ts` mirrors backend contract shapes, including:
- `RuntimeConfig` with loss-streak amount threshold + per-market overrides
- `BotStatus` with `paperTradeOverride`
- `TradeRecord`, `OpenPosition`, `Signal`, `ScannedMarket`, `Alert`

---

## Layout / Responsiveness

`app/app/index.tsx`:
- `<768px`: single-column stacked layout
- `>=768px`: two-column sections for chart/risk and signal/alerts
- max content width `1200px`

---

## Running

```bash
cd app
npm install
npx expo start --web
```

Mobile (Expo Go):

```bash
cd app
npx expo start
```

---

## Source of Truth

- Screen composition: `app/app/index.tsx`
- Commands/API: `app/store/commandsApi.ts`
- Firestore sync: `app/hooks/useFirestoreSync.ts`
- Coinbase live feed: `app/hooks/useCoinbaseTicker.ts`
- Controls UI: `app/components/ControlsDashboard.tsx`
- Chart behavior: `app/components/PnlChart.tsx`

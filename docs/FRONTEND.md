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

### Screens (React Navigation)

Entry: `app/App.tsx` → `NavigationContainer` → `app/navigation/RootTabs.tsx` (bottom tabs).

On startup, `PushNotificationsRegistration` ([`app/hooks/usePushNotifications.ts`](../app/hooks/usePushNotifications.ts)) registers the device for trade-taken push if running on a physical device with notification permission. See [PUSH_NOTIFICATIONS.md](./PUSH_NOTIFICATIONS.md).

| Tab                 | File                                | Role                                                         |
| ------------------- | ----------------------------------- | ------------------------------------------------------------ |
| Dashboard (initial) | `app/screens/DashboardScreen.tsx`   | Main ops dashboard (status, chart, blotter, signals, alerts) |
| Controls            | `app/screens/ControlsTabScreen.tsx` | `app/components/ControlsScreen.tsx` — bot controls           |
| Analysis            | `app/screens/AnalysisTabScreen.tsx` | `app/components/TradeAnalysisScreen.tsx` — trade analytics   |

---

## Data Flow

### Firestore sync (`app/hooks/useFirestoreSync.ts`)

Subscriptions:

- `bot/state` -> `botSlice.setStatus` + connection flag
- `bot/risk` -> `botSlice.setRisk` (with fallback retention during brief listener gaps)
- `bot/config` -> `botSlice.setConfig`
- `bot/aiModel` -> `botSlice.setAiModel` (latest model version/metrics + last error)
- `trades` (ordered by `createdAt desc`) -> `tradesSlice.setTrades`
- `positions` -> `positionsSlice.setPositions`
- `bot/signals` -> `signalsSlice.setSignalsAndScanned`
- `alerts` (ordered by `timestamp desc`, `limit(200)`) -> `alertsSlice.setAlerts`

### Push registration (`app/hooks/usePushNotifications.ts`)

- Not a Firestore listener; writes **to** `bot/pushDevices/devices/{deviceId}` on mount.
- Skips web and non-physical devices.
- Requires `extra.eas.projectId` in `app.json` for Expo push token.
- Full setup, Apple credentials, and troubleshooting: [PUSH_NOTIFICATIONS.md](./PUSH_NOTIFICATIONS.md).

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
- `priceContext`
- `commandsApi` (RTK Query)

---

## Command Surface

Frontend calls `commandHandler` through `app/store/commandsApi.ts`.

Supported commands:

- `pause`
- `resume`
- `reset_paper`
- `fund_paper` (add USD to paper balance; pass `amount`)
- `toggle_strategy`
- `toggle_paper`
- `update_config`
- `refresh_trades_from_kalshi`
- `sync_kalshi_app_trades` (legacy manual sync without bundled settlement reconcile)
- `reconcile_pnl`

`update_config` supports:

- global scope
- per-market scope (`KXBTC`, `KXETH`, `KXSOL`, `KXXRP`, `KXDOGE`, `KXBNB`, `KXHYPE`)
- override payload including risk, momentum, entry-hour, top-up, early-exit, loss-streak, spread, and sizing controls.
- includes AI block-predicted-losses toggle (`aiModelBlockPredictedLosses`, default off) and decision threshold at global scope.

---

## Component Map

Rendered on dashboard (in order):

- `StatusBar`
- `OverviewPanel`
- `PnlChart`
- `ControlsDashboard` (`app/components/ControlsDashboard/ControlsDashboard.tsx`)
- `CryptoPrices`
- `TradeBlotter`
- `SignalFeed`
- `AlertFeed`

### `OverviewPanel`

Combines risk gauges and settled-trade stats under a single **OVERVIEW** section. **Net today** is realized P&L from trades settled on the current **US/Eastern** calendar day (`America/New_York`, including DST). The daily loss budget and midnight reset follow the same boundary.

### `StatusBar`

- Shows connectivity, paused/running state, paper/live badge, scan stats.
- Can issue `pause`/`resume`, `reset_paper`, and `toggle_paper`.
- Uses `paperTradeOverride` when present to avoid waiting for config refresh.

### `ControlsDashboard`

- Implementation: `app/components/ControlsDashboard/ControlsDashboard.tsx` (shared types/keys in the same folder).
- Exposes runtime config controls by category.
- Supports global vs market-scoped overrides (global-only knobs for early TP/CL are mirrored from root config when a per-market scope is selected).
- **POSITION RULES** is a parent fold containing collapsible sub-sections:
  - **TOP-UP**
  - **STOP-LOSS** (live exit monitor)
  - **EARLY TAKE-PROFIT** / **EARLY CUT-LOSS** (global-only in overrides)
- Other sections include:
  - loss-streak controls, including rolling loss amount (`lossStreakMaxLossAmount`)
  - entry-hour controls (`disabledEntryHoursEt`, strict-mode options)
  - spread/displacement/trend/sizing controls
  - high-edge defer (entry deferral when edge is high on young markets)
  - AI block-predicted-losses toggle (`aiModelBlockPredictedLosses`); decision threshold and size multiplier (`aiDecisionMultiplier`) are separate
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
- Refresh icon invokes **`refresh_trades_from_kalshi`** (Kalshi fills sync, market reconcile, settlement P&L reconcile in one backend call).
- Displays AI prediction fields on trades when present (`aiPredWinProb`, `aiPredLabel`, `aiModelVersion`).

### Analysis tab (`TradeAnalysisScreen` + `AnalyticsModelView`)

- Shows latest AI training status from `bot/aiModel` (model version, train time, validation metrics).
- Buckets settled trades by prediction confidence and compares predicted vs observed win rate.
- Includes a "Trust P&L" counterfactual column: realized P&L if you only kept trades the model labeled `win` (predicted `loss` treated as skipped / `$0`).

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

`app/app/(tabs)/index.tsx` (dashboard tab):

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

- Dashboard tab: `app/app/(tabs)/index.tsx`
- Analysis tab: `app/app/(tabs)/analysis.tsx`, `app/components/TradeAnalysisScreen.tsx`
- Commands/API: `app/store/commandsApi.ts`
- Firestore sync: `app/hooks/useFirestoreSync.ts`
- Coinbase live feed: `app/hooks/useCoinbaseTicker.ts`
- Controls UI: `app/components/ControlsDashboard/ControlsDashboard.tsx`
- Chart behavior: `app/components/PnlChart.tsx`

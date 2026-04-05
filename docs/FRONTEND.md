# Frontend — Expo Dashboard App

The frontend is an Expo (React Native + web) app in `app/`. It provides a
real-time monitoring dashboard that connects to the backend via Firestore
listeners. There is no direct Kalshi API access from the frontend — all
market data flows through the Cloud Functions backend into Firestore.

---

## Architecture Overview

```
Firestore (real-time listeners)
  │
  ▼
useFirestoreSync hook
  │
  ▼
Redux Store (RTK slices)
  │
  ▼
Dashboard Screen
  ├── StatusBar         (connection, controls, config summary)
  ├── StrategyPanel     (strategy description)
  ├── PnlChart          (today's cumulative P&L, interactive SVG)
  ├── RiskGauge         (daily P&L, loss/position/capital limits)
  ├── SignalFeed        (active signals + scanned markets)
  ├── AlertFeed         (severity-tagged alerts)
  └── TradeBlotter      (open + closed trades)
```

---

## Data Flow

1. **Firebase Init** (`lib/firebase.ts`): Initializes the Firebase app,
   exports `firestore` (Firestore instance) and `functions` (callable
   Functions client, region `us-central1`).

2. **Firestore Sync** (`hooks/useFirestoreSync.ts`): Sets up `onSnapshot`
   listeners on mount, tears them down on unmount. Each listener dispatches
   a Redux action when data arrives:

   | Firestore Path | Redux Action | Slice |
   |----------------|-------------|-------|
   | `doc("bot","state")` | `setStatus` + `setConnected(true)` | `botSlice` |
   | `doc("bot","risk")` | `setRisk` | `botSlice` |
   | `doc("bot","config")` | `setConfig` | `botSlice` |
   | `collection("trades")` | `setTrades` | `tradesSlice` |
   | `collection("positions")` | `setPositions` | `positionsSlice` |
   | `doc("bot","signals")` | `setSignalsAndScanned` | `signalsSlice` |
   | `collection("alerts")` limit 200 | `setAlerts` | `alertsSlice` |

3. **Redux Store** (`store/store.ts`): Central store with 5 entity slices
   plus RTK Query middleware for commands.

4. **Components**: Read from Redux via `useSelector`, render UI. The only
   write path is `commandsApi` (pause/resume/reset).

---

## Redux Store

### Store Configuration

```typescript
const store = configureStore({
  reducer: {
    bot:         botReducer,
    trades:      tradesReducer,
    positions:   positionsReducer,
    signals:     signalsReducer,
    alerts:      alertsReducer,
    [commandsApi.reducerPath]: commandsApi.reducer,
  },
  middleware: (getDefault) =>
    getDefault().concat(commandsApi.middleware),
});
```

### State Shape

```typescript
interface RootState {
  bot: {
    status: BotStatus | null;       // paused, scanCount, lastScanAt, etc.
    risk: RiskStatus | null;        // daily P&L, loss used, limits
    config: RuntimeConfig | null;   // active configuration values
    connected: boolean;             // Firestore connection status
  };
  trades: {
    trades: TradeRecord[];          // all trades, newest first
  };
  positions: {
    positions: OpenPosition[];      // currently open positions
  };
  signals: {
    signals: Signal[];              // latest cycle's trading signals
    scannedMarkets: ScannedMarket[];// all evaluated markets
  };
  alerts: {
    alerts: Alert[];                // up to 200 recent alerts
  };
}
```

### Slices

| File | Slice | Actions | Notes |
|------|-------|---------|-------|
| `store/botSlice.ts` | `bot` | `setStatus`, `setRisk`, `setConfig`, `setConnected` | Core bot metadata |
| `store/tradesSlice.ts` | `trades` | `setTrades` | Full replacement on each snapshot |
| `store/positionsSlice.ts` | `positions` | `setPositions` | Full replacement on each snapshot |
| `store/signalsSlice.ts` | `signals` | `setSignalsAndScanned` | Signals + scanned markets together |
| `store/alertsSlice.ts` | `alerts` | `setAlerts` | Capped to 200 entries in the reducer |

### Commands API

`store/commandsApi.ts` uses RTK Query to call the backend's `commandHandler`
Cloud Function:

```typescript
const commandsApi = createApi({
  reducerPath: "commandsApi",
  baseQuery: fakeBaseQuery(),
  endpoints: (builder) => ({
    sendCommand: builder.mutation({
      queryFn: async ({ command, strategyId }) => {
        await httpsCallable(functions, "commandHandler")({
          command, strategyId
        });
        return { data: null };
      },
    }),
  }),
});
```

**Available commands:**
- `pause` — pause the trading bot
- `resume` — resume the trading bot
- `reset_paper` — clear all trades, positions, alerts, and reset paper balance
- `toggle_strategy` — enable/disable a strategy (with optional `strategyId`)

---

## Navigation

The app uses Expo Router (file-based routing):

```
app/
  _layout.tsx    # Root Stack layout + Redux Provider
  index.tsx      # Dashboard (default route)
```

There is a single screen — the Dashboard. The root layout wraps the tree
in a Redux `Provider` and sets a dark theme via `contentStyle`.

---

## Components

### StatusBar (`components/StatusBar.tsx`)

The operational header bar showing:
- **Connection status**: Green/red dot based on Firestore connectivity
- **Bot state**: Running / Paused badge with toggle button
- **Paper mode**: Yellow "PAPER" badge when in paper trading mode
- **Controls**: Pause/Resume button, Paper Reset button
- **Scan stats**: Scan count, last scan timestamp
- **Config summary**: One-line display of key runtime configuration values
  (edge %, volume, position size, etc.)

Uses `useSendCommandMutation` for pause/resume/reset actions.

### StrategyPanel (`components/StrategyPanel.tsx`)

Static card describing the active strategy. No Redux connection — purely
presentational with hardcoded "Custom" strategy description.

### PnlChart (`components/PnlChart.tsx`)

Interactive SVG chart showing today's (UTC) cumulative settled P&L:

- **Data source**: Derives from `trades` slice — filters settled trades
  for the current UTC date, builds a cumulative time series starting from
  $0 at 00:00:00Z
- **Rendering**: Custom `react-native-svg` with:
  - Catmull-Rom spline interpolation (smooth curves)
  - Green line/fill for P&L ≥ $0, red for < $0
  - Signed area patches (trapezoids from line to $0 axis)
  - Y-axis with auto-scaled ticks (thinned by pixel gap to prevent overlap)
  - Adaptive left gutter for narrow screens
- **Interaction**: Tap/press on the chart to show interpolated P&L value
  and time at that position. Uses `measureInWindow` + `pageX/pageY` for
  accurate cross-platform coordinate resolution
- **All-time total**: Displays cumulative settled P&L across all time

### RiskGauge (`components/RiskGauge.tsx`)

Visual gauge bars for risk metrics from `bot.risk`:

- Daily net realized P&L
- Daily loss used vs daily loss limit
- Open positions vs max open positions
- Capital deployed vs total capital limit

Each metric renders as a progress bar with color coding (green → yellow → red).

### SignalFeed (`components/SignalFeed.tsx`)

Two sections:
- **Active Signals** (last 10, reversed): Shows ticker, side, edge %,
  entry price, depth
- **Scanned Markets** (last 20, sorted by edge): Shows ticker, best bids,
  implied asks, edge %, signal status

### AlertFeed (`components/AlertFeed.tsx`)

Scrollable list of alerts with severity-based coloring:
- `info` — gray
- `warning` — yellow
- `error` — red
- `critical` — bright red

### TradeBlotter (`components/TradeBlotter.tsx`)

Two tables:
- **Open / Partial**: Currently active trades with entry details, cost, fees
- **Closed (Settled)**: Completed trades with P&L, settlement time, status badge

Includes column headers, status badges (color-coded), and formatted
currency values. Uses horizontal layout with monospace font for alignment.

The backend may create multiple `TradeRecord` rows per ticker (for example
`strategy: "custom"` plus `strategy: "hedge"` after a late-game hedge); the
blotter lists each document. Position-level P&L at settlement is described
in `docs/BACKEND.md` §9.

---

## Types (`lib/types.ts`)

The frontend maintains its own copy of shared types that mirror the
backend's Firestore document shapes:

| Type | Purpose |
|------|---------|
| `BotState` | `"running" \| "paused" \| "error"` |
| `StrategyInfo` | Strategy metadata (id, name, description, enabled) |
| `RuntimeConfig` | Active configuration values (edge thresholds, risk limits, etc.) |
| `BotStatus` | Bot operational state (paused, scanCount, balances, etc.) |
| `RiskStatus` | Risk metrics (daily P&L, loss used, limits, positions) |
| `ScannedMarket` | Evaluated market snapshot (ticker, bids, asks, edge, signal) |
| `Signal` | Trading signal details (ticker, prices, fees, edge, depth) |
| `TradeRecord` | Full trade record (ticker, prices, contracts, cost, P&L, status) |
| `OpenPosition` | Open position (ticker, contracts, cost, prices) |
| `Alert` | Alert message with severity and timestamp |

---

## Styling

The app uses a dark theme throughout with a monospace font family for
financial data. Colors follow a consistent palette:

| Purpose | Color |
|---------|-------|
| Background | `#111827` (containers), `#0a0f1a` (screen) |
| Border | `#1f2937` |
| Text (primary) | `#e5e7eb` |
| Text (secondary) | `#9ca3af`, `#6b7280` |
| Positive / profit | `#10b981` (green) |
| Negative / loss | `#ef4444` (red) |
| Warning | `#f59e0b` (amber) |
| Accent | `#60a5fa` (blue) |

---

## Running the App

### Web

```bash
cd app
npm install
npx expo start --web
```

### Mobile (Expo Go)

```bash
cd app
npm install
npx expo start
# Scan the QR code with Expo Go
```

### Mobile (Development Build)

```bash
cd app
npx expo run:ios    # or run:android
```

### Prerequisites

- Update `lib/firebase.ts` with your Firebase project's web app config
  (from Firebase Console → Project Settings → Web App)
- The backend must be deployed and writing to Firestore for data to appear
- For local development, connect to Firebase emulators by adding emulator
  connections in `lib/firebase.ts` (see `SETUP.md`)

---

## Responsive Layout

The Dashboard screen (`app/index.tsx`) uses a responsive two-column layout:

- **Narrow (< 768px)**: Single column, all components stacked vertically
- **Wide (≥ 768px)**: Two-column grid with PnlChart + RiskGauge on the
  left, and SignalFeed + AlertFeed + TradeBlotter on the right

The PnlChart SVG width adapts to `useWindowDimensions().width` (capped
at 600px) and the Y-axis gutter widens on screens ≤ 400px to prevent
label clipping.

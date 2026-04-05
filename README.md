# kalshi-trader

Kalshi trading bot built with Firebase Cloud Functions (backend) and Expo (frontend).

## Architecture

- **Backend**: Firebase Cloud Functions (scheduled every 1 minute, internal 5-iteration loop at ~10s intervals)
- **Frontend**: Expo app (React Native + web) with Redux Toolkit + Firestore real-time listeners
- **Database**: Firebase Firestore (persistence + real-time dashboard updates)
- **Trading**: Kalshi REST API via `kalshi-typescript` SDK

## Project Structure

```
kalshi-trader/
  functions/        # Firebase Cloud Functions (TypeScript)
    src/
      index.ts      # tradingEngine, prunePriceHistoryDaily, commandHandler
      trading-engine.ts
      scanner.ts
      evaluator.ts
      executor.ts
      exit-monitor.ts
      risk.ts
      strategies/
      firestore-persistence.ts
      kalshi-client.ts
      config.ts
      types.ts
      logger.ts
  app/              # Expo app (React Native + web)
    app/
      _layout.tsx   # Root layout (Redux Provider)
      index.tsx     # Dashboard screen
    components/     # UI components
    store/          # Redux Toolkit slices + RTK Query
    hooks/          # Firestore sync hook
    lib/            # Firebase init + types
  firebase.json
  firestore.rules
```

## Setup

### Prerequisites

- Node.js 20+
- Firebase CLI (`npm i -g firebase-tools`)
- A Firebase project (update `.firebaserc` with your project ID)
- Kalshi API credentials

### Backend (Cloud Functions)

```bash
cd functions
cp .env.example .env
# Edit .env with your Kalshi API credentials

npm install
npm run build

# Local testing
firebase emulators:start --only functions,firestore

# Deploy
firebase deploy --only functions
firebase deploy --only firestore:rules
```

### Frontend (Expo App)

```bash
cd app

# Update lib/firebase.ts with your Firebase project config
# (get from Firebase Console > Project Settings > Web App)

npm install

# Web
npx expo start --web

# iOS/Android
npx expo start
```

### Environment Variables

Set these in `functions/.env` or via Firebase Functions config:

| Variable | Required | Default | Description |
|---|---|---|---|
| `KALSHI_API_KEY` | Yes | - | Kalshi API key ID |
| `KALSHI_PRIVATE_KEY_PEM` | Yes | - | RSA private key (PEM format) |
| `PAPER_TRADE` | No | `false` | Enable paper trading mode |
| `PAPER_INITIAL_BALANCE` | No | `10000` | Starting paper balance ($) |
| `MAX_POSITION_SIZE` | No | `50` | Max $ per position leg |
| `MAX_OPEN_POSITIONS` | No | `7` | Max concurrent positions |
| `DAILY_LOSS_LIMIT` | No | `10000` | Daily realized loss limit ($) |
| `TOTAL_CAPITAL_LIMIT` | No | `10000` | Total capital deployment limit ($) |

See `functions/.env.example` for the full list.

## Cloud Functions

### `tradingEngine` (Scheduled)

Runs every 1 minute with 5 internal iterations (~10s apart):

1. Read bot state from Firestore
2. Discover open markets via Kalshi REST
3. Fetch orderbooks (throttled, with 429 retry)
4. Record price history
5. Evaluate arb opportunities + run momentum strategy
6. Execute trades (paper or live FOK orders)
7. Check exit conditions (time, reversal with optional **late-game hedge**, stop-loss, trailing stop, take-profit)
8. Check settlements (including two-legged positions after a hedge)
9. Write state, risk, signals to Firestore
10. Write alerts

### `prunePriceHistoryDaily` (Scheduled)

Runs once per day at **1:35 PM Eastern** (`America/New_York`). For each
`priceHistory/{ticker}` document, keeps only snapshots from the **current
Eastern calendar day** (timestamps may be stored as ms, ISO strings, or
Firestore timestamps). **Deletes** the document entirely when no snapshots
remain (e.g. settled markets). Preserves `peakRoiPct` on docs that still have
snapshots. `savePriceHistory` uses merge writes so routine updates do not wipe
`peakRoiPct`.

### `commandHandler` (Callable)

Handles frontend commands via RTK Query:

- `pause` / `resume` — toggle bot
- `reset_paper` — clear trades, positions, alerts, **activity logs**, reset paper balance
- `toggle_strategy` — enable/disable a strategy

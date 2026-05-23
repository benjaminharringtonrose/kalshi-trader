# kalshi-trader

Kalshi trading bot with:
- Firebase Cloud Functions backend (`functions/`)
- Expo dashboard frontend (`app/`)
- Firestore persistence + realtime UI sync

## Docs

- `docs/BACKEND.md` — runtime, commands, Firestore model, defaults, scripts
- `docs/STRATEGY.md` — entry model, execution, exits, defaults
- `docs/FRONTEND.md` — dashboard architecture, command surface, UI behavior
- `docs/PUSH_NOTIFICATIONS.md` — trade-taken iOS push (Expo + Firestore trigger)

## Architecture Snapshot

- **Backend**: scheduled trading engine + callable command API
- **Frontend**: Firestore listeners + Redux Toolkit + RTK Query commands
- **Realtime prices**: Coinbase websocket (frontend-only display panel)
- **Trading venue**: Kalshi REST via `kalshi-typescript`

## Project Structure

```text
kalshi-trader/
  functions/        # Firebase Cloud Functions (TypeScript, Node 22)
  app/              # Expo dashboard (React Native + web)
  docs/             # Backend/strategy/frontend references
```

## Setup

### Prerequisites

- Node.js 22+
- Firebase CLI
- Firebase project configured in `.firebaserc`
- Kalshi API credentials for backend trading

### Backend

```bash
cd functions
cp .env.example .env
npm install
npm run build
firebase emulators:start --only functions,firestore
```

Deploy:

```bash
cd functions
npm run deploy
```

### Frontend

```bash
cd app
npm install
npx expo start --web
```

## Callable Commands (via frontend)

- `pause`
- `resume`
- `reset_paper`
- `toggle_strategy`
- `toggle_paper`
- `update_config`
- `refresh_trades_from_kalshi`
- `sync_kalshi_app_trades`
- `reconcile_pnl`

## Notes

- Runtime defaults come from `functions/src/config/index.ts`.
- Dashboard config changes write Firestore overrides (global or per-market scope).
- For script inventory and operational references, use `docs/BACKEND.md`.

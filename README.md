# kalshi-trader

Kalshi trading bot with:
- Firebase Cloud Functions backend (`functions/`)
- Expo dashboard frontend (`app/`)
- Firestore persistence + realtime UI sync

## Docs

See [`docs/README.md`](docs/README.md) for the full index. The high-traffic ones:

- [`docs/BACKEND.md`](docs/BACKEND.md) — runtime, cycle modes, Firestore model, defaults, scripts
- [`docs/STRATEGY.md`](docs/STRATEGY.md) — entry model, execution, exits, defaults
- [`docs/TRADE_DECISION_FLOW.md`](docs/TRADE_DECISION_FLOW.md) — high-level cycle flowchart
- [`docs/ENTRY_LOGIC_FLOW.md`](docs/ENTRY_LOGIC_FLOW.md) — per-candidate entry pipeline
- [`docs/FRONTEND.md`](docs/FRONTEND.md) — dashboard architecture, command surface, UI behavior
- [`docs/PUSH_NOTIFICATIONS.md`](docs/PUSH_NOTIFICATIONS.md) — trade-taken iOS push

## Architecture Snapshot

- **Backend**: scheduled trading engine + callable command API
- **Frontend**: Firestore listeners + Redux Toolkit + RTK Query commands
- **Realtime prices**: Coinbase websocket (frontend-only display panel)
- **Trading venue**: Kalshi REST via `kalshi-typescript`

## Project Structure

```text
kalshi-trader/
  functions/                 # Firebase Cloud Functions (TypeScript, Node 22)
    src/
      bot/
        trading-engine.ts    # thin dispatcher; selects cycle mode + dispatches
        cycle/               # cycle modes: full / idle-heavy / idle-minimal / manual-pause
        market/              # Kalshi market discovery + scan-result projection
        policy/              # pre-trade gates (risk, entry-hours, loss-streak)
        trade/               # live order placement + exit lifecycle
        settlement/          # open → settled transition + Kalshi sanity-check
        strategies/          # EV-directional + registry + momentum-trend helper
      services/              # Kalshi/Coinbase clients, reconcile helpers
      persistence/           # Firestore reads/writes
      ml/                    # GRU trainer + inference
      utils/                 # logger, retry, concurrency, fill-compat, ...
      types/                 # shared domain types
      config/                # env defaults + runtime overrides
  app/                       # Expo dashboard (React Native + web)
  docs/                      # Backend/strategy/frontend references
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

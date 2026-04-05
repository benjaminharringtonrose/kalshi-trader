# kalshi-trader — Setup Guide

Step-by-step instructions to get the project fully running.

---

## Prerequisites

- **Node.js 20+** installed
- **Firebase CLI** installed globally: `npm i -g firebase-tools`
- **Kalshi API credentials** (API key ID + RSA private key)
- A Google account for Firebase

---

## Step 1: Create a Firebase Project

1. Go to [console.firebase.google.com](https://console.firebase.google.com)
2. Click **Add project** → name it (e.g. `kalshi-trader`) → continue
3. Disable Google Analytics (not needed) → **Create project**

### Enable Firestore

1. In the Firebase Console sidebar, click **Build → Firestore Database**
2. Click **Create database**
3. Choose a region (e.g. `us-central1`) → **Start in test mode** → **Create**

### Upgrade to Blaze Plan

Cloud Functions require the **Blaze (pay-as-you-go)** plan:

1. In the Firebase Console, click the **Spark** plan badge in the bottom-left
2. Select **Blaze** and add a billing account
3. Set a budget alert if desired (typical dev usage is pennies/month)

### Register a Web App

1. In Firebase Console → **Project Settings** (gear icon) → **General** tab
2. Scroll to **Your apps** → click the web icon (`</>`)
3. Register app name (e.g. `kalshi-trader-web`) → **Register app**
4. Copy the `firebaseConfig` object — you'll need it in Step 3

---

## Step 2: Update `.firebaserc`

Open `/kalshi-trader/.firebaserc` and replace the project ID with your real one:

```json
{
  "projects": {
    "default": "your-actual-firebase-project-id"
  }
}
```

Your project ID is visible in the Firebase Console URL: `console.firebase.google.com/project/YOUR-PROJECT-ID/...`

---

## Step 3: Update Frontend Firebase Config

Open `/kalshi-trader/app/lib/firebase.ts` and replace the placeholder config with the real values from Step 1:

```typescript
const firebaseConfig = {
  apiKey: "AIzaSy...",
  authDomain: "your-project.firebaseapp.com",
  projectId: "your-project",
  storageBucket: "your-project.appspot.com",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abc123",
};
```

---

## Step 4: Set Up Kalshi API Credentials

```bash
cd functions
cp .env.example .env
```

Edit `functions/.env`:

```env
KALSHI_API_KEY=your-kalshi-api-key-id
KALSHI_PRIVATE_KEY_PEM="-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----"
PAPER_TRADE=true
PAPER_INITIAL_BALANCE=1000
```

> **Start with `PAPER_TRADE=true`** — this simulates trades without real money. Change to `false` only after you've verified everything works.

The PEM key must be a single line with `\n` for newlines, or you can use the multi-line format if your shell supports it.

---

## Step 5: Log In to Firebase CLI

```bash
firebase login
```

This opens a browser for Google auth. Use the same account that owns your Firebase project.

---

## Step 6: Deploy Firestore Rules + Indexes

From the project root (`/kalshi-trader`):

```bash
firebase deploy --only firestore
```

This deploys the open security rules and creates the required indexes for `trades` (ordered by `createdAt`) and `alerts` (ordered by `timestamp`).

---

## Step 7: Build and Deploy Cloud Functions

```bash
cd functions
npm install
npm run build
cd ..
firebase deploy --only functions
```

This deploys two Cloud Functions:

- **`tradingEngine`** — runs every 1 minute via Cloud Scheduler (5 internal iterations at ~10s intervals)
- **`commandHandler`** — callable function for pause/resume/reset/toggle

After deploying, you can verify in the Firebase Console under **Build → Functions** that both functions appear.

---

## Step 8: Run the Expo App

```bash
cd app
npm install
npx expo start --web
```

This opens the dashboard in your browser. It will connect to Firestore via real-time listeners and display data as the trading engine writes it.

For mobile:

```bash
npx expo start
# Scan the QR code with Expo Go (iOS/Android)
```

---

## Optional: Test Locally with Emulators

If you want to test without deploying to Firebase:

```bash
# From project root
firebase emulators:start --only functions,firestore
```

Then temporarily add emulator connections in `app/lib/firebase.ts` **after** the existing initialization:

```typescript
import { connectFirestoreEmulator } from "firebase/firestore";
import { connectFunctionsEmulator } from "firebase/functions";

// Add these lines at the bottom of the file:
if (__DEV__) {
  connectFirestoreEmulator(firestore, "localhost", 8080);
  connectFunctionsEmulator(functions, "localhost", 5001);
}
```

The emulator UI is available at `http://localhost:4000`.

---

## Verifying It Works

1. **Check Cloud Functions logs**: Firebase Console → Functions → Logs, or `firebase functions:log`
2. **Check Firestore data**: Firebase Console → Firestore → you should see `bot/state`, `bot/risk`, `bot/config`, `bot/signals` documents
3. **Check the dashboard**: The Expo web app should show the status bar updating with scan counts and the latest scan time

### Expected first-run behavior (paper mode)

- The bot discovers crypto markets via Kalshi REST API
- Price history builds up over the first few minutes
- Once enough snapshots exist, momentum signals fire
- Paper trades appear in the Trade Blotter
- Exits trigger based on trailing stop / stop-loss / take-profit / time rules
- All updates appear in real time on the dashboard

---

## Configuration Reference

All config is via environment variables in `functions/.env`. Key settings:

| Variable | Default | Description |
|---|---|---|
| `KALSHI_API_KEY` | (required) | Kalshi API key ID |
| `KALSHI_PRIVATE_KEY_PEM` | (required) | RSA private key PEM |
| `PAPER_TRADE` | `false` | Paper trading mode |
| `PAPER_INITIAL_BALANCE` | `10000` | Starting paper balance |
| `MAX_POSITION_SIZE` | `50` | Max $ per position leg |
| `MAX_OPEN_POSITIONS` | `7` | Max concurrent positions |
| `DAILY_LOSS_LIMIT` | `10000` | Daily loss limit ($) |
| `TOTAL_CAPITAL_LIMIT` | `10000` | Total capital limit ($) |
| `MIN_EDGE_PCT` | `10` | Minimum arb/scan edge % |
| `MIN_MINUTES_BEFORE_CLOSE` | `7` | Do not enter if fewer than N min to close |
| `MAX_MINUTES_TO_CLOSE` | `15` | Do not enter if more than N min to close (0 = off) |
| `MIN_LEG_IMPLIED_ASK` | `0.55` | Both legs must be ≥ this implied ask |
| `MOMENTUM_MIN_EDGE_PCT` | `10` | Minimum edge for momentum signals |
| `MOMENTUM_MIN_ENTRY_IMPLIED_ASK` | `0.55` | Minimum entry price for directional trades |
| `MOMENTUM_MAX_ENTRY_IMPLIED_ASK` | `0.88` | Maximum entry price for directional trades |
| `EXIT_STOP_LOSS_PCT` | `18` | Stop-loss threshold (%) |
| `EXIT_TRAIL_GIVEBACK_PCT_POINTS` | `5` | Trailing stop giveback (pp) |
| `EXIT_TRAIL_MIN_PEAK_PROFIT_PCT` | `2` | Min peak to arm trailing (%) |
| `EXIT_CLOSE_DEADLINE_MINUTES` | `3` | Exit before market close (min) |
| `EXIT_MIN_PROFIT_PCT` | `1.5` | Take-profit threshold (%) |
| `CRYPTO_EXCLUDE_TICKER_PREFIXES` | `KXHYPE` | Comma-separated tickers to skip |

See `docs/BACKEND.md` for the full configuration reference, or `functions/src/config.ts` for all defaults.

---

## Going Live (Real Money)

When you're ready to trade with real funds:

1. Set `PAPER_TRADE=false` in `functions/.env`
2. Redeploy: `cd functions && npm run build && cd .. && firebase deploy --only functions`
3. Monitor closely via the dashboard and Firebase Functions logs
4. Consider tightening Firestore rules if the app is exposed publicly

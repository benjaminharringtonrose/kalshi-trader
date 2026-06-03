# Push notifications — trade-taken alerts (iOS)

Remote push alerts when the bot (or, optionally, Kalshi import sync) creates a new **open** trade row in Firestore. Delivery uses **Expo Push** (free tier) → Apple APNs → the physical iPhone running the dashboard app.

This is a **personal ops notification** path: there is no in-app notification center and no per-user auth on device tokens.

---

## End-to-end flow

```text
┌─────────────────┐     register token      ┌──────────────────────────────────┐
│  Expo app       │ ───────────────────────►│ Firestore                        │
│  (physical      │   bot/pushDevices/      │   bot/pushDevices/devices/{id}   │
│   iPhone)       │   devices/{deviceId}    │   { expoPushToken, enabled, … }  │
└────────┬────────┘                         └──────────────────────────────────┘
         │                                              ▲
         │ APNs                                         │ onCreate
         │                                              │
         ▼                                              │
┌─────────────────┐     Expo Push API     ┌─────────────┴──────────────────────┐
│  iOS banner     │ ◄──────────────────── │ Cloud Function: onTradeCreatedPush │
└─────────────────┘                       │   trigger: trades/{tradeId}        │
                                          └─────────────▲──────────────────────┘
                                                        │
                                          ┌─────────────┴──────────────────────┐
                                          │ saveTrade() → trades/{id}          │
                                          │   executor (live/paper entries)    │
                                          │   exit-monitor (hedges)            │
                                          │   kalshi-external-trade-sync       │
                                          └────────────────────────────────────┘
```

**Why a Firestore trigger instead of inline `saveTrade`?** All writers that create `trades` documents are covered without touching the executor or exit monitor. The function filters which rows actually send a push.

---

## What triggers a push

`onTradeCreatedPush` runs on **every** new document in `trades/{tradeId}`. [`shouldSendTradeTakenPush`](../functions/src/services/push-notifications.ts) then applies:

| Condition | Push sent? |
| --------- | ---------- |
| `status === "open"` | Required |
| `strategy !== "hedge"` | Required |
| `external !== true` | Required **unless** testing flag is on (see below) |
| `paperTrade === true` | Allowed when `PUSH_ON_PAPER_TRADES` is enabled (default **on**) |

**Included:** live and paper bot directional entries and top-ups (each new `trades` row is a separate document, so top-ups can produce multiple pushes). Paper pushes use **Paper …** titles so you can tell them from live.

**Excluded:** hedge rows, settled/pending/failed rows on create (settlements use `onTradeSettledPush`), and Kalshi portfolio import rows unless the external testing flag is on.

### Testing flag: external (import) trades

[`PUSH_ON_EXTERNAL_TRADES_FOR_TESTING`](../functions/src/services/push-notifications.ts) (currently `true`) also allows pushes when `external: true`. That helps verify the pipeline using **`refresh_trades_from_kalshi`** / app trade sync without placing a live bot order.

- Push title uses **External trade** instead of **Trade taken**.
- Set the constant to `false` and redeploy before treating production behavior as “bot entries only.”

---

## Notification copy

Built by [`buildTradeTakenPushContent`](../functions/src/services/push-notifications.ts), aligned with executor alert text ([`functions/src/bot/trade/executor.ts`](../functions/src/bot/trade/executor.ts)):

| Case | Title | Body example |
| ---- | ----- | ------------ |
| Live entry | Trade taken | `SOL 8:45 — 5 YES @ $0.4200` |
| Paper entry | Paper trade taken | `SOL 8:45 — 5 YES @ $0.4200` |
| Top-up (`entryReason` starts with `top-up`, case-insensitive) | Trade top-up | `Top-up: SOL 8:45 — 5 YES @ $0.4200` |
| Paper top-up | Paper top-up | `Top-up: SOL 8:45 — 5 YES @ $0.4200` |
| External import (testing flag on) | External trade | `SOL 8:45 — 5 YES @ $0.4200` |

Entry price and settlement P&L use [`formatPushUsd`](../functions/src/services/push-notifications.ts) (4 decimal places).

Ticker label uses [`formatTickerShort`](../functions/src/utils/ticker-display.ts) (e.g. `KXSOL15M-…` → `SOL 8:45`).

---

## Code map

| Layer | File | Role |
| ----- | ---- | ---- |
| App registration | [`app/hooks/usePushNotifications.ts`](../app/hooks/usePushNotifications.ts) | Permissions, `getExpoPushTokenAsync`, Firestore upsert |
| Stable device id | [`app/utils/pushDeviceId.ts`](../app/utils/pushDeviceId.ts) | AsyncStorage key `@kalshi-trader/push-device-id` |
| App entry | [`app/App.tsx`](../app/App.tsx) | `<PushNotificationsRegistration />` next to `FirestoreSync` |
| Expo config | [`app/app.json`](../app/app.json) | `plugins: ["expo-notifications"]`, `extra.eas.projectId`, `ios.bundleIdentifier` |
| EAS | [`app/eas.json`](../app/eas.json) | CLI / build profiles (not required for local `expo run:ios`) |
| Push service | [`functions/src/services/push-notifications.ts`](../functions/src/services/push-notifications.ts) | Filter, message body, token load, Expo send |
| Trigger export | [`functions/src/index.ts`](../functions/src/index.ts) | `onTradeCreatedPush` — `onDocumentCreated("trades/{tradeId}")` |
| Tests | [`functions/src/__tests__/push-notifications.test.ts`](../functions/src/__tests__/push-notifications.test.ts) | Filter + copy unit tests |

**Dependencies:** `expo-notifications`, `expo-device`, `expo-constants` (app); `expo-server-sdk` (functions).

**Firebase project:** `kalshi-trader-1476b` ([`app/utils/firebase.ts`](../app/utils/firebase.ts)) — functions must deploy to the same project.

---

## Firestore: device tokens

Path: **`bot/pushDevices/devices/{deviceId}`**

- `pushDevices` is a **container document** under collection `bot`.
- `devices` is a **subcollection**; each phone/install gets one document.

| Field | Type | Purpose |
| ----- | ---- | ------- |
| `expoPushToken` | string | Expo push token (`ExponentPushToken[…]`) |
| `platform` | string | `ios` or `android` |
| `updatedAt` | string | ISO timestamp of last registration |
| `enabled` | boolean | Soft opt-out (`false` skips send; default treated as enabled) |

`deviceId` is **not** the Expo token. It is a stable UUID stored in AsyncStorage on the device so re-registration updates the same Firestore doc.

**Security:** [`firestore.rules`](../firestore.rules) are open for this personal project; tokens are writable from the app. Tighten rules if you add auth later.

---

## One-time setup (Apple + Expo)

You do **not** need an App Store Connect app record or EAS cloud builds for local push testing.

| Step | Where | Notes |
| ---- | ----- | ----- |
| Apple Developer Program | [developer.apple.com](https://developer.apple.com) | Required for APNs Auth Key |
| App ID + Push capability | Identifiers | Bundle ID: **`com.benjaminrowz.kalshitrader`** |
| APNs Auth Key (`.p8`) | Keys | Download once; upload to Expo — **do not commit** |
| Upload key to Expo | `cd app && npx eas credentials` or [expo.dev](https://expo.dev) → Credentials | Key ID, Team ID, `.p8` file |
| EAS project | [`app/app.json`](../app/app.json) `extra.eas.projectId` | Required for `getExpoPushTokenAsync` |

Example credential values (IDs are not secret):

- **Bundle ID:** `com.benjaminrowz.kalshitrader`
- **APNs Key ID:** `3M8P4GDYSR`
- **Team ID:** `8N9LXDQ33D`

---

## Build and deploy

### 1. Deploy Cloud Function

First Firestore **Eventarc** trigger in the project may fail once with an IAM propagation error; wait 5–10 minutes and retry.

```bash
cd functions
npm run build
firebase deploy --only functions:onTradeCreatedPush
```

Logs:

```bash
firebase functions:log --only onTradeCreatedPush
```

### 2. Native app (after plugin or native changes)

```bash
cd app
npx expo prebuild --clean --platform ios
npm run ios:device
```

Use a **physical iPhone**. The iOS Simulator is unreliable for remote push.

### 3. Register the device

1. Install and open the app.
2. Accept the notification permission prompt.
3. In Firestore Console: `bot` → `pushDevices` → `devices` → confirm a doc with `expoPushToken` and `enabled: true`.

If registration fails, check the device Metro/console for `[push]` warnings (missing `projectId`, permission denied, etc.).

---

## Verification checklist

| Check | How |
| ----- | --- |
| Token in Firestore | `bot/pushDevices/devices/*` has `expoPushToken` |
| Function deployed | Firebase Console → Functions → `onTradeCreatedPush` |
| Live entry push | Bot places live trade → banner **Trade taken** |
| External test push | `PUSH_ON_EXTERNAL_TRADES_FOR_TESTING === true` + Kalshi sync creates `external: true` open row → **External trade** |
| Paper entry push | Paper entry with `paperTrade: true` → **Paper trade taken** (unless `PUSH_ON_PAPER_TRADES=false`) |
| Backend logs | `firebase functions:log --only onTradeCreatedPush` — “no push devices registered” means no tokens |

---

## Troubleshooting

### Deploy: Eventarc Service Agent / permission denied

Symptom:

```text
Permission denied while using the Eventarc Service Agent
```

`onDocumentCreated` is the first **Firestore → Eventarc** trigger in the project. Fixes:

1. Wait 5–10 minutes, redeploy `functions:onTradeCreatedPush`.
2. In [GCP IAM](https://console.cloud.google.com/iam-admin/iam?project=kalshi-trader-1476b), ensure `service-PROJECT_NUMBER@gcp-sa-eventarc.iam.gserviceaccount.com` has **Eventarc Service Agent**.
3. Enable **Eventarc API** (and Cloud Functions / Cloud Run if prompted).

### No token in Firestore

- Running on simulator or web (registration skipped).
- Notification permission denied in iOS Settings.
- Missing `extra.eas.projectId` in `app.json`.
- App not rebuilt after adding `expo-notifications` plugin.

### Token present but no push on trade

- Function not deployed or wrong Firebase project.
- Trade filtered out (paper with `PUSH_ON_PAPER_TRADES=false`, hedge, non-open, external with testing flag off).
- `enabled: false` on device doc.
- Invalid/stale Expo token (check function logs for Expo ticket errors).

### Push on simulator

Not supported for reliable end-to-end testing; use a physical device.

---

## Changing behavior

| Goal | Action |
| ---- | ------ |
| Stop external/import test pushes | Set `PUSH_ON_EXTERNAL_TRADES_FOR_TESTING = false` in `push-notifications.ts`, redeploy |
| Disable paper-trade pushes | Set `PUSH_ON_PAPER_TRADES=false` in functions env, redeploy |
| Settlement pushes | `onTradeSettledPush` — live + paper when `PUSH_ON_PAPER_TRADES` is on |
| Disable one phone | Set `enabled: false` on its `bot/pushDevices/devices/{id}` doc |
| Android | Same Expo path; add FCM credentials in EAS when you ship Android builds |

---

## Big spot-move alerts (trading engine)

When **`SPOT_MOVE_PUSH_ENABLED`** is true (default) and Coinbase credentials are configured, each **`runTradingCycle`** checks watched assets for sharp short-window moves and sends an Expo push to registered devices.

| Setting | Default | Meaning |
| ------- | ------- | ------- |
| `SPOT_MOVE_PUSH_MIN_PCT` | `2.5` | Absolute % move over the window required |
| `SPOT_MOVE_PUSH_WINDOW_MINUTES` | `5` | 1m-candle window (open → latest close) |
| `SPOT_MOVE_PUSH_COOLDOWN_MINUTES` | `15` | Min time between pushes per asset |
| `SPOT_MOVE_PUSH_WATCH_PREFIXES` | `KXBTC,KXETH,KXSOL,KXXRP` | Kalshi prefixes with Coinbase mapping |

**Copy example:** title `BTC moved +3.2%`, body `5m Coinbase spot move`.

Implementation: [`functions/src/services/spot-move-push.ts`](../functions/src/services/spot-move-push.ts), invoked from [`trading-engine.ts`](../functions/src/bot/trading-engine.ts) (runs even when the bot is manually paused). Cooldown state is stored on `bot/state` as `spotMovePushLastByPrefix`.

---

## Out of scope (v1)

- In-app notification UI / history
- Per-user or auth-scoped tokens
- Paper, hedge, exit, or settlement notifications (unless you change the filter)
- Guaranteed delivery (Expo/APNs best-effort; errors logged per ticket)

---

## Related docs

- [BACKEND.md](./BACKEND.md) — runtime overview and Firestore model
- [FRONTEND.md](./FRONTEND.md) — app architecture and hooks

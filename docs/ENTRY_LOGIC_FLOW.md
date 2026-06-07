# Entry logic flow

How the bot decides **whether to enter** a new trade (or top-up). After a signal is emitted, the **executor** runs risk, AI, and order placement — see [TRADE_DECISION_FLOW.md](./TRADE_DECISION_FLOW.md).

Entry strategy: **`custom.evaluate()`** in `functions/src/bot/strategies/ev-directional.ts` (EV directional). Scanner pre-filters: `functions/src/bot/market/scanner.ts`. The strategy is invoked from the **full cycle mode** ([`functions/src/bot/cycle/full-cycle.ts`](../functions/src/bot/cycle/full-cycle.ts)); other cycle modes (idle / paused) never call it. See [TRADE_DECISION_FLOW.md](./TRADE_DECISION_FLOW.md#cycle-mode-dispatcher) for the mode-selector.

---

## How `evaluate()` is called

```mermaid
flowchart LR
  TE[trading-engine dispatcher] --> FC[cycle/full-cycle]
  FC --> SCAN[market/scanner: fetch + filter]
  SCAN --> CTX[Build StrategyContext]
  CTX --> REG[StrategyRegistry.evaluate]
  REG --> EV[strategies/ev-directional custom.evaluate]
  EV --> SIGS[StrategySignal array]
  SIGS --> EXEC[trade/executor.executeTrade per signal]
```

---

## `StrategyContext` inputs

Each call to `evaluate(ctx)` receives:

| Field | Source | Used for |
| ----- | ------ | -------- |
| `candidates` | Scanner + orderbooks | One loop iteration per market |
| `openPositions` | Firestore | Block duplicate entry; top-up rules |
| `priceHistoryMap` | Firestore price snapshots | Kalshi implied-YES trend |
| `recentTrades` | Firestore | Per-asset loss cooldown |
| `spotDataMap` | Coinbase (optional) | Strike distance, RSI, volume, EMA, edge nudges |
| `marketOverridesByPrefix` | Dashboard per-asset config | `withMarketOverrides()` → merged `momentumCfg` / `riskCfg` |
| `scanCount` | Bot state | Top-up min cycles since open |

Returns: `StrategySignal[]` (0 or more per scan cycle).

---

## Before `evaluate()` (scanner)

```mermaid
flowchart TD
  FETCH[fetchOpenMarkets] --> CRYPTO{cryptoOnly + prefix + 15m?}
  CRYPTO -->|No| DROP[Drop]
  CRYPTO -->|Yes| VOL{volume ≥ MIN_VOLUME?}
  VOL -->|No| DROP
  VOL -->|Yes| WIN{close time in horizon}
  WIN -->|No| DROP
  WIN -->|Yes| OB[fetchOrderbooksForMarkets]
  OB --> CAND[candidates → evaluate loop]
```

---

## `custom.evaluate()` — full per-candidate flow

**One iteration per `{ market, orderbook }` candidate.** Order matches the source.

```mermaid
flowchart TD
  START([for each candidate]) --> OVR[withMarketOverrides — per-asset momentum/risk]
  OVR --> B1{best YES + NO bids?}
  B1 -->|No| SKIP([continue — next candidate])
  B1 -->|Yes| B2{open position on ticker?}

  B2 -->|Yes| TU[top-up gates: enabled · max count · cycles/time · close window · cooldown · same side]
  TU -->|Fail| SKIP
  TU -->|Pass| TUOK[isTopUp = true]
  B2 -->|No| NEW[isTopUp = false]

  TUOK --> B3
  NEW --> B3

  B3{min minutes after open}
  B3 -->|Fail| SKIP
  B3 -->|Pass| B4{minutes to close valid?<br/>min before close · max to close}
  B4 -->|Fail| SKIP
  B4 -->|Pass| B5{entry hour disabled ET?<br/>non-strict mode}
  B5 -->|Yes| SKIP
  B5 -->|No| B6{spread ≤ max?<br/>directional leg OR combined}
  B6 -->|No| SKIP
  B6 -->|Yes| LOAD[load history · spot · strike · depths · dominance]

  LOAD --> OS{openingSnipe ON<br/>AND history length = 1?}
  OS -->|Yes| TF[tryFavorite opening path]
  TF -->|signal emitted| SKIP
  TF -->|no signal| MAIN[main trend path]
  OS -->|No| MAIN

  MAIN --> M1[impliedYesTrendStrength]
  M1 -->|null| SKIP
  M1 --> M2{displacement ≥ min?}
  M2 -->|No| SKIP
  M2 --> DMODE{dualLegEdgeSelectionEnabled?}

  DMODE -->|Yes| DL0{implied asks > 0?}
  DL0 -->|No| SKIP
  DL0 --> DL1{volume trend ≥ min?}
  DL1 -->|No| SKIP
  DL1 --> DL2[scoreLegCandidate YES + NO<br/>per-leg gates + edge + build prechecks]
  DL2 --> DL3[pickBestLeg — max edgePct<br/>tie: trend strength]
  DL3 -->|no eligible leg| SKIP
  DL3 -->|winner| DL4[resolvePositionSize]
  DL4 --> DL5[buildDirectionalSignal]
  DL5 -->|null| SKIP
  DL5 -->|OK| PUSH

  DMODE -->|No| M3[pick side from up/down trend strength]
  M3 -->|neither qualifies| SKIP
  M3 --> M4{side agrees with displacement?}
  M4 -->|No| SKIP
  M4 --> M5{min strike distance?<br/>+ strict entry hours if on}
  M5 -->|No| SKIP
  M5 --> M6{top-up spot vs strike?}
  M6 -->|Blocked| SKIP
  M6 --> M7{loss cooldown same prefix+side?}
  M7 -->|Yes| SKIP
  M7 --> M8{spot momentum confirms?}
  M8 -->|Fail| SKIP
  M8 --> M9{RSI exhaustion?<br/>gate enabled}
  M9 -->|Yes| SKIP
  M9 --> M10{volume trend ≥ min?}
  M10 -->|No| SKIP
  M10 --> M11{EMA cross confirms?}
  M11 -->|Fail| SKIP
  M11 --> M12{implied asks > 0?}
  M12 -->|No| SKIP
  M12 --> M13{cheap-entry trend strong enough?}
  M13 -->|No| SKIP
  M13 --> EV[computeEvEdge → edgePct]
  EV --> M14{edge ≥ minEdge?<br/>× top-up / cheap multipliers}
  M14 -->|No| SKIP
  M14 --> M15{high-edge early defer?}
  M15 -->|Yes| SKIP
  M15 --> M16[resolvePositionSize]
  M16 --> BUILD[buildDirectionalSignal]
  BUILD -->|null| SKIP
  BUILD -->|OK| PUSH
  PUSH --> NEXT([next candidate])
  SKIP --> NEXT
```

**Important branch behavior**

- **`openingSnipe`** (first snapshot only): runs `tryFavorite`; **only skips** main path if a signal was emitted. If snipe fails, evaluation **falls through** to the main trend path (dual-leg or legacy depending on flag).
- **`dualLegEdgeSelectionEnabled`** (default off): after trend + displacement, scores **both** legs and picks max `edgePct` among eligible sides. Per-asset toggle: Controls → Entry Guards → **Dual-leg edge pick**.

---

## `tryFavorite()` — opening snipe path

Shared helper inside `evaluate()`. Picks the **favorite** side (`yesAsk ≥ noAsk` → YES, else NO). Does **not** use step-count trend.

```mermaid
flowchart TD
  TF([tryFavorite]) --> D{dominance ≥ openingMinDominance?}
  D -->|No| FAIL([return false])
  D -->|Yes| SIDE[side = favorite YES or NO]
  SIDE --> SD{min strike distance?}
  SD -->|No| FAIL
  SD --> TU{top-up spot vs strike?}
  TU -->|Blocked| FAIL
  TU --> LC{loss cooldown?}
  LC -->|Yes| FAIL
  LC --> RSI{RSI exhaustion?<br/>gate enabled}
  RSI -->|Yes| FAIL
  RSI --> VOL{volume trend ≥ min?}
  VOL -->|No| FAIL
  VOL --> EV[computeEvEdge<br/>strength = dominance / max ask]
  EV --> ME{edge ≥ minEdge?}
  ME -->|No| FAIL
  ME --> DEF{high-edge early defer?<br/>includes openingSnipePath flag}
  DEF -->|Yes| FAIL
  DEF --> SIZE[resolvePositionSize]
  SIZE --> BLD[buildDirectionalSignal]
  BLD -->|null| FAIL
  BLD -->|OK| OK([signals.push · return true])
```

---

## Main path — pick YES or NO (legacy, flag off)

When **`dualLegEdgeSelectionEnabled`** is **off** (default), leg selection uses trend-first logic on Kalshi implied-YES history (`momentum-trend.ts`):

```mermaid
flowchart LR
  H[priceHistoryMap ticker] --> TS[Count up/down steps over window]
  TS --> UP{upStrength ≥ minTrend?}
  TS --> DN{downStrength ≥ minTrend?}
  UP -->|only up| YES[side = YES]
  DN -->|only down| NO[side = NO]
  UP -->|both| PICK[side = stronger strength]
  DN -->|both| PICK
  UP -->|neither| SKIP[skip candidate]
  DN -->|neither| SKIP
  YES --> DISP{displacement agrees?<br/>YES needs disp ≥ 0 · NO needs disp ≤ 0}
  NO --> DISP
  PICK --> DISP
  DISP -->|No| SKIP
  DISP -->|Yes| GATES[remaining spot / edge gates]
```

## Main path — dual-leg edge pick (flag on)

When **`dualLegEdgeSelectionEnabled`** is on (dashboard / `MOMENTUM_DUAL_LEG_EDGE_ENABLED`, per-asset in Controls → Entry Guards), the main path **replaces** trend-first leg pick with dual scoring:

```mermaid
flowchart TD
  TS[Trend + min displacement OK] --> MV[market checks:<br/>implied asks + volume trend]
  MV --> SC[scoreLegCandidate YES and NO]
  SC --> PICK[pickBestLeg: max edgePct among eligible]
  PICK -->|none| DEF[DualLegNoEligibleSide defer<br/>logs edgeYes / edgeNo + reject reasons]
  PICK -->|winner| EMIT[resolvePositionSize + buildDirectionalSignal]
```

Each leg must pass its own trend/displacement, strike, spot gates, build prechecks (price band, depth, spread), `minEdge`, and high-edge early defer. Tie-break: higher trend strength on that side. Opening snipe and top-ups unchanged.

---

## `computeEvEdge()` → `edgePct`

Baseline: Kalshi **YES mid** from orderbook. Nudges (when data exists):

- depth imbalance (`depthWeight`)
- trend strength × `probBoostPerStrength` (signed for chosen side)
- Coinbase spot vs strike, spot momentum, lag bonus

Then:

```text
winProb   = adjustedProb (YES) or 1 − adjustedProb (NO)
cost      = buyPrice + takerFee(buyPrice)
EV        = winProb × (1 − cost) − (1 − winProb) × cost
edgePct   = (EV / cost) × 100
```

Entry requires `edgePct ≥ minEdgePct` (higher when top-up or cheap-entry band applies).

---

## `resolvePositionSize()` → contract count

| `positionSizingMode` | Behavior |
| -------------------- | -------- |
| `edge` (default) | Scale between `minPositionSize` and `maxPositionSize` from edge above min |
| `trend_spread` | Blend trend strength + inverse combined spread (per-asset config) |

Optional ATR shrink when Coinbase spot is available.

---

## `buildDirectionalSignal()` — final emit checks

Even after all gates pass, the signal is only pushed if `directionalSignalBlockReason` returns null (same checks as leg scoring in dual-leg mode):

| Check | Default / notes |
| ----- | ---------------- |
| Implied asks valid | > 0 |
| **Price band** | `minEntryImpliedAsk` – `maxEntryImpliedAsk` on **chosen leg** |
| **Counterparty depth** | ≥ `minCounterpartyDepth` on resting bid |
| **Spread re-check** | Same combined or directional max as earlier |

On failure, deferral code **47** (`BuildDirectionalSignalFailed`) includes a **`buildBlock`** reason string (e.g. buy price above `maxEntryImpliedAsk`).

On success: returns `StrategySignal` with `suggestedPositionSize`, `edgePct`, entry feature fields (RSI, spot vs strike, trend stats, etc.).

---

## After `evaluate()` (executor — summary)

```mermaid
flowchart TD
  SIG([StrategySignal]) --> EST{est. P&L ≥ $0.50?}
  EST -->|No| SKIP([skip])
  EST -->|Yes| RISK{risk limits?}
  RISK -->|No| SKIP
  RISK -->|Yes| AI[GRU predict win prob]
  AI --> GATE{block predicted loss?}
  GATE -->|Yes| SKIP
  GATE -->|No| MULT[optional AI multiplier]
  MULT --> IOC[IOC buy]
  IOC -->|fill| TRADE([trade + position])
  IOC -->|no fill| SKIP
```

Details: [TRADE_DECISION_FLOW.md](./TRADE_DECISION_FLOW.md), [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md).

---

## Deferral logging

Failed gates log `[BUY-DEFERRAL-REASON]` with a `BuyDeferralCode` (e.g. `EdgeTooLow`, `CombinedSpreadTooWide`, `InsufficientTrendHistory`, `DualLegNoEligibleSide`). At end of cycle:

```text
Evaluated N/M candidates → K signals  { skipped counters... }
```

Use Cloud Functions logs to see why a market did not signal.

---

## Key source files

| Piece | File |
| ----- | ---- |
| Cycle dispatcher | `functions/src/bot/trading-engine.ts` |
| Full-cycle handler (calls `evaluate`) | `functions/src/bot/cycle/full-cycle.ts` |
| Scanner filters | `functions/src/bot/market/scanner.ts` |
| Scanned-market projection | `functions/src/bot/market/scanned-market.ts` |
| **`custom.evaluate()`** | `functions/src/bot/strategies/ev-directional.ts` |
| Trend math | `functions/src/bot/strategies/momentum-trend.ts` |
| Registry | `functions/src/bot/strategies/registry.ts` |
| Context type | `functions/src/bot/strategies/types.ts` |
| Order placement | `functions/src/bot/trade/executor.ts` |

Per-asset dashboard overrides: entry guards, position sizing, RSI 15m YES — see [STRATEGY.md](./STRATEGY.md).

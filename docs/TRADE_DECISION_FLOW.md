# Trade decision flow

High-level view of how the bot decides to enter, hold, exit, and settle a trade. For **entry-only** detail see [ENTRY_LOGIC_FLOW.md](./ENTRY_LOGIC_FLOW.md). For gate defaults see [STRATEGY.md](./STRATEGY.md); for AI see [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md).

---

## Main cycle (mermaid)

```mermaid
flowchart TD
  START([Every ~30s: trading cycle]) --> PAUSE{Bot paused?}
  PAUSE -->|Yes manual| IDLE[Exits + settlements only]
  PAUSE -->|No| HOURS{Restricted entry hours?}

  HOURS -->|Yes| IDLE
  HOURS -->|No| SCAN[Scan Kalshi crypto 15m markets]

  SCAN --> FILTER[Filter: volume, time-to-close, prefix, orderbook]
  FILTER --> STRAT[EV directional strategy per market]

  STRAT --> GATES{All entry gates pass?}
  GATES -->|No| SKIP1[Skip — no signal]
  GATES -->|Yes| SIGNAL[Build signal: side YES/NO, edge, size]

  SIGNAL --> EXEC[Executor]

  EXEC --> RISK{Risk + min est. P&L OK?}
  RISK -->|No| SKIP2[Skip]
  RISK -->|Yes| AI[LSTM predicts win prob]

  AI --> AIGATE{Block in-band losses ON<br/>and AI says loss?}
  AIGATE -->|Yes| SKIP3[Skip]
  AIGATE -->|No| MULT{AI says in-band win<br/>and multiplier > 1?}
  MULT -->|Yes| SCALE[Scale up contracts]
  MULT -->|No| ORDER
  SCALE --> ORDER[Place IOC buy order]

  ORDER -->|Filled| TRADE[Save trade + position]
  ORDER -->|No fill| SKIP4[Skip]

  TRADE --> HOLD[Hold position]

  HOLD --> EXIT{Exit monitor: stop / reversal /<br/>early TP / near close?}
  EXIT -->|Sell| SOLD[Close position early]
  EXIT -->|Hold| SETTLE{Market settled?}

  SETTLE -->|Yes| DONE[Write P&L, settle trade]
  SETTLE -->|No| HOLD

  IDLE --> EXIT2[Check exits on open positions]
  EXIT2 --> SETTLE2[Check settlements]
  SETTLE2 --> END([End cycle])

  SKIP1 --> END
  SKIP2 --> END
  SKIP3 --> END
  SKIP4 --> END
  SOLD --> END
  DONE --> END
```

---

## Five steps in plain English

### 1. Should we even look for trades?

Each cycle checks pause state, entry-hour rules, and daily loss limits. If the bot is **paused manually**, it only manages open positions — no new entries.

### 2. Find candidates

Fetch open Kalshi markets → keep 15m crypto → load orderbooks, price history, Coinbase spot (optional), per-asset config overrides.

### 3. Strategy says “buy YES”, “buy NO”, or nothing

For each market, the **EV directional** strategy runs a chain of gates (spread, trend, strike distance, RSI, spot, edge, price band, etc.). If everything passes it emits a **signal** with side, edge, and suggested size.

Special paths: **opening snipe** (first snapshot, pick favorite) and **top-up** (add to an existing position).

### 4. Executor places the order (or skips)

- Cap size by book depth and risk limits
- Skip if estimated P&L is below the minimum
- **AI (optional):** LSTM predicts win probability
  - **Block in-band losses** (off by default): skip if AI predicts loss inside the confidence band
  - **Decision multiplier** (default 1×): scale contracts up on in-band predicted wins
- Send **IOC buy** to Kalshi (immediate-or-cancel, with retry)

### 5. While holding → exit or settle

Each cycle checks open positions for stop loss, reversal, early take-profit, and near-close exits. When the 15m window ends, the market settles, P&L is written to Firestore, and push notifications may fire.

---

## Strategy entry funnel (step 3 detail)

```text
Market open & liquid?
  → spread OK?
  → trend strong enough (Kalshi implied-YES history)?
  → spot vs strike OK? (Coinbase, when enabled)
  → edge ≥ min?
  → implied ask in price band?
  → emit signal with suggested size
```

Per-asset dashboard overrides apply to many of these gates (entry guards, position sizing, RSI cap, etc.).

---

## What AI does (and doesn’t)

| Toggle | Default | Effect |
| ------ | ------- | ------ |
| Block in-band losses | Off | Can veto entries the model labels as loss inside the band |
| Decision multiplier | 1× | Can increase size when the model labels an in-band win |

AI does **not** pick the market or YES vs NO — the strategy does that first. AI only filters or scales **after** a signal exists.

---

## Key source files

| Stage | File |
| ----- | ---- |
| Scheduler / cycle | `functions/src/bot/trading-engine.ts` |
| Market scan | `functions/src/bot/scanner.ts` |
| Entry gates + signal | `functions/src/bot/strategies/ev-directional.ts` |
| Order + AI | `functions/src/bot/executor.ts` |
| Exits | `functions/src/bot/exit-monitor.ts` |
| Settlement | `functions/src/bot/trading-engine.ts` (`checkSettlements`) |

# Trade decision flow

High-level view of how the bot decides to enter, hold, exit, and settle a trade. For **entry-only** detail see [ENTRY_LOGIC_FLOW.md](./ENTRY_LOGIC_FLOW.md). For gate defaults see [STRATEGY.md](./STRATEGY.md); for AI see [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md).

The cycle is structured as a **thin dispatcher** (`[functions/src/bot/trading-engine.ts](../functions/src/bot/trading-engine.ts)`) that picks one of four **cycle modes** and delegates to the matching handler in `[functions/src/bot/cycle/](../functions/src/bot/cycle/)`.

---

## Cycle-mode dispatcher

```mermaid
flowchart TD
  START([Scheduler tick]) --> PREP[Load state · overrides · positions]
  PREP --> AR[Loss-streak auto-resume?]
  AR --> SP[Spot-move push · Kalshi app sync · entry-hours schedule]
  SP --> SEL{selectCycleMode}

  SEL -->|paused manually| MP[manual-pause]
  SEL -->|restricted hour, heavy already ran| IM[idle-minimal]
  SEL -->|restricted hour, first time this hour| IH[idle-heavy]
  SEL -->|otherwise| FULL[full]

  MP --> MP1[Backfill placeholder titles · sync daily P&L · writeStatusDocs]
  IM --> IM1[Backfill titles · settle outstanding · writeStatusDocs]
  IH --> IH1[Exits + settlements + scan snapshot, no entries]
  FULL --> FULL1[Scan → strategy → entries → exits → settlements]

  MP1 --> END([End])
  IM1 --> END
  IH1 --> END
  FULL1 --> END
```

Selection is pure (`[bot/cycle/mode-selector.ts](../functions/src/bot/cycle/mode-selector.ts)`): no I/O, no side effects.

| Mode           | When                                                                   | Does                                                       |
| -------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------- |
| `manual-pause` | Operator pressed Pause, **not** entry-hours auto-pause                 | Touch placeholder titles + daily P&L sync + status writes  |
| `idle-minimal` | Restricted entry hour, **and** the heavy pass already ran this ET hour | Backfill + settle + status writes                          |
| `idle-heavy`   | Restricted entry hour, **first** tick of the hour                      | Exits + settlements + scanned-markets snapshot, no entries |
| `full`         | Normal operation                                                       | Scan → strategy → entries → exits → settlements            |

Dry-run intentionally bypasses `manual-pause` so a paused bot can still be dry-run end-to-end.

---

## Full cycle (the common path)

```mermaid
flowchart TD
  START([full mode]) --> SCAN[fetchOpenMarkets → filter → fetchOrderbooks]
  SCAN --> CTX[buildPriceHistoryMap · Promise.all - Coinbase spot + loadTrades]
  CTX --> STRAT[StrategyRegistry.evaluate - EV directional]

  STRAT --> GATES{All entry gates pass?}
  GATES -->|No| SKIP1[Skip — no signal]
  GATES -->|Yes| SIGNAL[Signal: side YES/NO, edge, suggested size]

  SIGNAL --> AIPRE[Preload AI prior-trade tail once per cycle]
  AIPRE --> EXEC[executor.executeTrade]

  EXEC --> RISK{Risk + min est. P&L OK?}
  RISK -->|No| SKIP2[Skip]
  RISK -->|Yes| AI[GRU predicts win prob]

  AI --> AIGATE{Block predicted losses ON<br/>and AI says loss?}
  AIGATE -->|Yes| SKIP3[Skip]
  AIGATE -->|No| MULT{AI says win<br/>and multiplier > 1?}
  MULT -->|Yes| SCALE[Scale up contracts]
  MULT -->|No| ORDER
  SCALE --> ORDER[IOC buy + retry]

  ORDER -->|Filled| TRADE[Save trade + position]
  ORDER -->|No fill| SKIP4[Skip]

  TRADE --> EXIT[checkExits on open positions]
  EXIT --> SETTLE[checkSettlements - position → settled]
  SETTLE --> PERSIST[Promise.all - saveState + refreshKalshiBalanceIfLive]
  PERSIST --> STATUS[writeStatusDocs - risk + config + signals/scanned]
  STATUS --> END([End])

  SKIP1 --> EXIT
  SKIP2 --> EXIT
  SKIP3 --> EXIT
  SKIP4 --> EXIT
```

Note the **per-cycle preload** of the AI sequence tail (`loadTradeTailForAiSequence`). It runs once before the executor loop instead of N+1 times inside it.

---

## Five steps in plain English

### 1. Should we even look for trades?

The dispatcher picks a cycle mode (above). In `manual-pause` / `idle-minimal` / `idle-heavy`, new entries are skipped; only exits and settlements run (and only `idle-heavy` runs exits).

### 2. Find candidates

`fetchOpenMarkets` → filter to 15m crypto → load orderbooks → build price history → load Coinbase spot + recent trades in parallel.

### 3. Strategy says "buy YES", "buy NO", or nothing

For each market, the **EV directional** strategy runs a chain of gates (spread, trend, strike distance, RSI, spot, edge, price band, etc.). If everything passes it emits a **signal** with side, edge, and suggested size. Special paths: **opening snipe** (first snapshot, pick favorite) and **top-up** (add to an existing position). When `**dualLegEdgeSelectionEnabled`** is on (per-asset), the main path scores **both\*\* YES and NO and picks the side with highest eligible `edgePct` instead of trend-first leg pick.

### 4. Executor places the order (or skips)

- Cap size by book depth and risk limits
- Skip if estimated P&L is below the minimum
- **AI (optional):** GRU predicts win probability using the per-cycle preloaded sequence tail
  - **Block predicted losses** (off by default): skip if AI predicts loss (`p < threshold`)
  - **Decision multiplier** (default 1×): scale contracts up on predicted wins
- Send **IOC buy** to Kalshi (immediate-or-cancel, with retry)

### 5. While holding → exit or settle

Each cycle, `checkExits` evaluates open positions for stop loss, reversal, early TP/CL, and near-close exits. When the 15m window ends and Kalshi reports a YES/NO result, `checkSettlements` transitions trades from `open` → `settled` with **per-trade P&L** (no cost-share allocation; each row's P&L is computed from its own fills/contracts).

---

## Strategy entry funnel (step 3 detail)

```text
Market open & liquid?
  → spread OK?
  → trend + displacement OK?
  → [dual-leg ON] score YES + NO → pick max edge among eligible legs
  → [dual-leg OFF] pick side from Kalshi trend → spot / strike / edge gates
  → implied ask in price band?
  → emit signal with suggested size
```

Per-asset dashboard overrides apply to many of these gates (entry guards, position sizing, RSI cap, etc.).

---

## What AI does (and doesn't)

| Toggle                 | Default | Effect                                                      |
| ---------------------- | ------- | ----------------------------------------------------------- |
| Block predicted losses | Off     | Can veto entries the model labels as loss (`p < threshold`) |
| Decision multiplier    | 1×      | Can increase size when the model labels a win               |

AI does **not** pick the market or YES vs NO — the strategy does that first. AI only filters or scales **after** a signal exists.

---

## Key source files

| Stage                               | File                                                |
| ----------------------------------- | --------------------------------------------------- |
| Scheduler entry                     | `functions/src/index.ts` (`tradingEngine` callable) |
| Dispatcher                          | `functions/src/bot/trading-engine.ts`               |
| Cycle-mode selector                 | `functions/src/bot/cycle/mode-selector.ts`          |
| Full cycle handler                  | `functions/src/bot/cycle/full-cycle.ts`             |
| Idle-heavy handler                  | `functions/src/bot/cycle/idle-heavy.ts`             |
| Idle-minimal / manual-pause handler | `functions/src/bot/cycle/idle-minimal.ts`           |
| Market scan                         | `functions/src/bot/market/scanner.ts`               |
| Entry gates + signal                | `functions/src/bot/strategies/ev-directional.ts`    |
| Order + AI                          | `functions/src/bot/trade/executor.ts`               |
| Exits                               | `functions/src/bot/trade/exit-monitor.ts`           |
| Settlement (open → settled)         | `functions/src/bot/settlement/live-settlement.ts`   |

# Trading Strategy Reference

This document describes the complete decision pipeline — from market discovery through trade entry and exit — including optional **Coinbase** spot data and a **Polymarket** cross-check when L2 API credentials are configured (see [Polymarket quickstart](https://docs.polymarket.com/quickstart)).

---

## 0. End-to-end flow

```mermaid
flowchart TD
    Scan[Kalshi: open markets] --> Filter[Scanner filters + orderbooks]
    Filter --> History[Append price snapshots to Firestore]
    Filter --> Coinbase[Optional: CoinbaseService.buildSpotDataMap]
    Coinbase --> Poly[Optional: PolymarketService.buildPolymarketMap]
    Poly --> Registry[StrategyRegistry.evaluate]
    History --> Registry
    Registry --> Exec[executeTrade FOK]
    Exec --> Exits[checkExits single-sided → FOK sell or late-game hedge buy]
    Exits --> Settle[checkSettlements]
```

Inside **checkExits**, a losing **reversal** near expiry may place a **hedge**
(opposite-side FOK buy) instead of a sell; the position then holds both legs
until **Settle**.

- **Cycle interval**: `SCAN_INTERVAL_MS` (default 10,000 ms).
- **Strategy context** (`strategies/types.ts`): each strategy receives `candidates`, `openPositions`, `priceHistoryMap`, `recentTrades`, `spotDataMap` (empty when Coinbase is off or fetch failed), and `polymarketMap` (empty when Polymarket is off or fetch failed).

---

## 1. Entry Pipeline (How We Buy)

Every scan cycle, each candidate market must pass the gates below. The custom strategy lives in `strategies/ev-directional.ts`.

### 1.1 Market Discovery (`scanner.ts`)

| Gate               | Config                                                       | Default                       | Rule                                                                                           |
| ------------------ | ------------------------------------------------------------ | ----------------------------- | ---------------------------------------------------------------------------------------------- |
| Crypto filter      | `CRYPTO_ONLY`, `CRYPTO_EVENT_PREFIXES`                       | `true`, `[KXBTC, KXETH, ...]` | Ticker or event must match an allowed prefix                                                   |
| Exclude prefixes   | `CRYPTO_EXCLUDE_TICKER_PREFIXES`                             | `[KXHYPE]`                    | Drop tickers starting with these                                                               |
| Intraday/15M only  | `CRYPTO_INTRADAY_ONLY`, `CRYPTO_15M_ONLY`                    | `true`, `true`                | Skip daily-resolution crypto markets                                                           |
| Close-time window  | `SHORT_TERM_MIN_CLOSE_MINUTES`, `SHORT_TERM_MAX_CLOSE_HOURS` | `5 min`, `12 h`               | Market must close between 5 min and 12 h from now                                              |
| Binary + volume    | `MIN_VOLUME` or `MIN_VOLUME_15M`                             | `25000`                       | `market_type === "binary"` and contract volume above threshold                                 |
| Loose listing mode | `MOMENTUM_LOOSE_LISTING_FILTER`                              | `true`                        | When enabled, skips strict volume check (binary only + optional `MOMENTUM_MIN_LISTING_VOLUME`) |

Orderbooks are fetched with throttling (`ORDERBOOK_MIN_INTERVAL_MS`, default 120 ms).

### 1.2 Coinbase prefetch (`trading-engine.ts`, `coinbase-service.ts`)

When `COINBASE_ENABLED` is true (defaults to true only if both `COINBASE_API_KEY` and `COINBASE_API_SECRET` are set):

1. Unique **asset prefixes** are derived from candidate tickers (first segment before `-`, with trailing `\d+[Mm]` stripped — e.g. `KXBTC15M-...` → `KXBTC`).
2. `CoinbaseService.buildSpotDataMap(prefixes)`:
   - One `getBestBidAsk` batch for all mapped Coinbase product IDs.
   - Per prefix: `getProductCandles` with `ONE_MINUTE` granularity (~15 minutes of history).
3. Each prefix gets a `SpotSnapshot` in `types.ts`:

```typescript
{
  (spotPrice, atr, spotMomentumPct, fetchedAt);
}
```

- **ATR**: average true range over consecutive 1m candles (classic TR: max of range, |high−prevClose|, |low−prevClose|).
- **spotMomentumPct**: percent change from first candle open to last candle close in that window.

**Kalshi → Coinbase mapping** (`KALSHI_PREFIX_TO_COINBASE` in `coinbase-service.ts`): e.g. `KXBTC` → `BTC-USD`, `KXETH` → `ETH-USD`, `KXSOL` → `SOL-USD`, plus XRP, DOGE, LTC, ADA, LINK, AVAX, DOT, SHIB, BNB, TON, TRX, BCH. Prefixes not in the map get no spot row.

If Coinbase is disabled or errors, `spotDataMap` is empty; strategy behavior matches the pre-Coinbase Kalshi-only path.

### 1.3 Polymarket prefetch (`trading-engine.ts`, `polymarket-service.ts`)

When `POLY_MARKET_ENABLED` is true (defaults to true only if `POLY_MARKET_API_KEY`, `POLY_MARKET_API_SECRET`, and `POLY_MARKET_PASSPHRASE` are all set):

1. After Coinbase, `PolymarketService.buildPolymarketMap(candidates)` loads active markets from the public **Gamma** API (`gamma-api.polymarket.com`), up to `POLY_MARKET_GAMMA_MAX` rows (default `400`).
2. Each Kalshi candidate is matched **heuristically**: keyword overlap from ticker/title (via `KALSHI_PREFIX_TO_POLY_KEYWORDS` plus tokenized text), optional **close-time alignment** (`POLY_MARKET_MAX_CLOSE_DELTA_HOURS`; default `0` = no time filter, so short Kalshi windows can still pair with longer-dated Polymarket questions), liquidity floor (`POLY_MARKET_MIN_LIQUIDITY`), and Gamma `acceptingOrders` (we do **not** exclude `restricted` markets — Gamma marks most active markets that way, and we only read public prices).
3. **YES probability**: when `POLY_MARKET_PREFER_CLOB_MID` is true (default), the service reads the public CLOB **order book** for the Yes token (`clobTokenIds[0]`) and uses mid-price; otherwise it falls back to Gamma `outcomePrices`.

The trio of API credentials matches the [TypeScript client setup](https://docs.polymarket.com/quickstart#typescript) for future L2-authenticated calls; **today’s cross-check uses only public Gamma + public CLOB endpoints** (no on-chain signing in this path).

If Polymarket is disabled or the fetch fails, `polymarketMap` is empty and momentum behaves like the pre-Polymarket path for poly-specific gates and EV terms.

### 1.4 Strategy evaluation (`strategies/ev-directional.ts`)

Each candidate with a valid two-sided orderbook enters the loop.

#### Pre-trend filters

| Gate                 | Config                                             | Default   | Log counter          |
| -------------------- | -------------------------------------------------- | --------- | -------------------- |
| Missing book         | —                                                  | —         | `skipped.noBook`     |
| Already open         | —                                                  | —         | `skipped.open`       |
| Eligible for trading | `MIN_MINUTES_AFTER_OPEN`                           | `0`       | `skipped.ineligible` |
| Time-to-close        | `MIN_MINUTES_BEFORE_CLOSE`, `MAX_MINUTES_TO_CLOSE` | `3`, `15` | `skipped.ttc`        |
| Loss cooldown        | `MOMENTUM_LOSS_COOLDOWN_MS`                        | `120000`  | `skipped.cooldown` — blocks re-entry **same asset prefix + same side** after a settled loss (opposite side allowed)   |
| Spread               | `MOMENTUM_MAX_SPREAD`                              | `0.06`    | `skipped.spread`     |
| Poly vs Kalshi (optional) | `MOMENTUM_POLY_MAX_DISAGREEMENT`              | `0` (off) | `skipped.polyDisagree` |
| Poly direction (optional) | `MOMENTUM_POLY_CONFIRMATION_REQUIRED`       | `false`   | `skipped.polyConfirm`  |

When a `PolymarketSnapshot` exists for the ticker and `MOMENTUM_POLY_MAX_DISAGREEMENT` > 0, skip if `|poly.impliedYesMid − kalshiYesMid|` exceeds that threshold. When `MOMENTUM_POLY_CONFIRMATION_REQUIRED` is true, require Polymarket’s YES mid to sit on the same side of `0.5` as the Kalshi YES mid relative to the chosen trade side (see `strategies/ev-directional.ts`).

#### Optional ATR skip

If `MOMENTUM_ATR_MAX_SKIP_MULTIPLE` > 0 and Coinbase data exists for the prefix, skip when:

```
(spot.atr / spot.spotPrice) > MOMENTUM_ATR_MAX_SKIP_MULTIPLE * min(impliedYesAsk, impliedNoAsk)
```

Counter: `skipped.atrSkip`. Default multiple is `0` (disabled).

#### Alternate entry paths (skip full trend stack)

- **`MOMENTUM_ALWAYS_OPEN_FAVORITE`**: each cooldown window (`MOMENTUM_FAVORITE_RETRY_COOLDOWN_MS`), try the **favorite** path only (dominant side by implied ask), then `continue` (no trend path for that ticker this cycle).
- **`MOMENTUM_OPENING_SNIPE_ENABLED`**: if price history has exactly one snapshot, try **opening favorite** once.

**Favorite path** (`tryFavorite`): requires `|impliedYesAsk − impliedNoAsk| >= MOMENTUM_OPENING_MIN_DOMINANCE`; side is the higher implied ask; trend strength for EV is `dominance / max(impliedYesAsk, impliedNoAsk)`.

Current defaults:

- `MOMENTUM_OPENING_SNIPE_ENABLED = true`
- `MOMENTUM_OPENING_MIN_DOMINANCE = 0.05`
- `MOMENTUM_ALWAYS_OPEN_FAVORITE = false`

#### Top-up mode (add to an existing winner)

If a position for the same ticker is already open, momentum can emit another
directional signal (marked `isTopUp: true`) instead of skipping immediately.

Top-up gates in `ev-directional.ts`:

| Gate | Config | Default | Counter |
| --- | --- | --- | --- |
| Master switch | `MOMENTUM_TOP_UP_ENABLED` | `false` | `skipped.open` when off |
| Max add count | `MOMENTUM_TOP_UP_MAX_COUNT` | `1` | `skipped.open` |
| Too soon after first open | `MOMENTUM_TOP_UP_MIN_CYCLES_SINCE_OPEN` OR `MOMENTUM_TOP_UP_MIN_MS_SINCE_FIRST_OPEN` | `5 cycles` OR `300000 ms` | `skipped.topUpTooSoon` |
| Too early in contract lifecycle | `MOMENTUM_TOP_UP_MAX_MINUTES_TO_CLOSE` | `8` | `skipped.topUpCloseWindow` |
| Per-ticker re-entry cooldown | `MOMENTUM_TOP_UP_COOLDOWN_MS` | `60000 ms` | `skipped.cooldown` |
| Side must match held side | — | — | `skipped.open` |
| Spot vs strike confirmation (optional) | `MOMENTUM_TOP_UP_MIN_SPOT_VS_STRIKE_PCT` | `0.2` | `skipped.topUpVsStrike` |

When top-up is active, trend and edge requirements are stricter:

- Trend threshold becomes `MOMENTUM_MIN_TREND_STRENGTH * MOMENTUM_TOP_UP_TREND_MULTIPLIER` (default `1.3x`).
- Edge threshold becomes `MOMENTUM_MIN_EDGE_PCT * MOMENTUM_TOP_UP_EDGE_MULTIPLIER` (default `1.5x`).

#### High-edge early-market defer (new)

After edge is computed (both favorite/opening-snipe and main trend paths), the
strategy may skip **just this cycle** and re-check next tick.

Rule (`shouldDeferHighEdgeEarlyCycle` in `ev-directional.ts`):

```
if enabled
and edgePct >= MOMENTUM_HIGH_EDGE_DEFER_MIN_EDGE_PCT
and minutesSinceOpen < MOMENTUM_HIGH_EDGE_DEFER_MAX_MARKET_AGE_MINUTES
and (
  spread >= MOMENTUM_HIGH_EDGE_DEFER_MIN_SPREAD
  or historyLen <= MOMENTUM_MIN_SNAPSHOTS + MOMENTUM_HIGH_EDGE_DEFER_THIN_HISTORY_EXTRA
  or openingSnipePath
)
=> skip this scan cycle
```

Defaults:

- `MOMENTUM_HIGH_EDGE_DEFER_ENABLED = true`
- `MOMENTUM_HIGH_EDGE_DEFER_MIN_EDGE_PCT = 20`
- `MOMENTUM_HIGH_EDGE_DEFER_MAX_MARKET_AGE_MINUTES = 3`
- `MOMENTUM_HIGH_EDGE_DEFER_MIN_SPREAD = 0.04`
- `MOMENTUM_HIGH_EDGE_DEFER_THIN_HISTORY_EXTRA = 0`

Counter: `skipped.highEdgeEarlyDefer`.

#### Main trend path

Counters: `evaluated` increments for candidates that reach the trend logic.

| Gate                          | Config                                | Default | Counter                   |
| ----------------------------- | ------------------------------------- | ------- | ------------------------- |
| Enough history                | `MOMENTUM_MIN_SNAPSHOTS`              | `4`     | `skipped.noTrend`         |
| Displacement                  | `MOMENTUM_MIN_DISPLACEMENT`           | `0.01`  | `skipped.lowDisp`         |
| Direction strength            | `MOMENTUM_MIN_TREND_STRENGTH`         | `0.6`   | `skipped.noDirection`     |
| Displacement agrees with side | —                                     | —       | `skipped.dirDispMismatch` |
| Spot vs Kalshi (optional)     | `MOMENTUM_SPOT_CONFIRMATION_REQUIRED` | `false` | `skipped.spotConfirm`     |

Spot confirmation: when enabled and `spotMomentumPct ≠ 0`, require `sign(spotMomentum)` to match the chosen side (YES if momentum > 0, NO if < 0).

Additional active entry filters in current momentum code:

| Gate | Config | Default | Counter |
| --- | --- | --- | --- |
| RSI exhaustion (spot-only) | `MOMENTUM_RSI_EXHAUSTION_MAX_ENTRY` | `78` | `skipped.rsiExhaustion` |
| Spot volume trend floor (spot-only) | `MOMENTUM_VOLUME_MIN_TREND_FOR_ENTRY` | `0.6` | `skipped.volumeDecline` |
| EMA cross alignment (spot-only) | `MOMENTUM_EMA_CROSS_CONFIRM_ENABLED` | `true` | `skipped.emaCrossFail` |
| Cheap-entry trend tightening | `MOMENTUM_CHEAP_ENTRY_MAX_IMPLIED_ASK`, `MOMENTUM_CHEAP_ENTRY_MIN_TREND_MULT` | `0.65`, `1.2` | `skipped.cheapEntryWeakTrend` |

#### EV-based edge calculation

Base (Kalshi orderbook):

```
yesBid           = 1 − impliedNoAsk
mid              = (impliedYesAsk + yesBid) / 2
depthRatio       = yesDepth / (yesDepth + noDepth)   // or 0.5 if zero total
depthAdj         = (depthRatio − 0.5) * MOMENTUM_DEPTH_WEIGHT
momentumAdj      = trendStrength * MOMENTUM_PROB_BOOST_PER_STRENGTH
directedMomentum = +momentumAdj if side YES else −momentumAdj
```

**Spot augmentation** (only when `spotInputs` is set **and** `spot.atr > 0`, and Kalshi `floor_strike` parses as a positive number):

```
rawDist          = (spotPrice − strike) / strike
atrScale         = spot.atr * 3
normalizedDist   = clamp((spotPrice − strike) / atrScale, −1, 1)
distAdj          = normalizedDist * MOMENTUM_SPOT_DISTANCE_WEIGHT
spotAdj         += (side YES ? distAdj : −distAdj)

If spot momentum direction matches side:
  spotAdj += |spotMomentumPct / 100| * MOMENTUM_SPOT_MOMENTUM_WEIGHT

Lag hint (spot moved vs Kalshi mid still near 0.5):
  kalshiMoveImplied = |impliedYesAsk − 0.5|
  if |rawDist| > 0.002 and kalshiMoveImplied < |rawDist| * 0.5:
    spotAdj += 0.02
```

**Polymarket augmentation** (when `polymarketMap` has a row for this ticker and `MOMENTUM_POLY_SPREAD_WEIGHT` ≠ 0):

`mid` below is the same Kalshi YES mid as in the base block (`(impliedYesAsk + yesBid) / 2`).

```
polyAdj = (poly.impliedYesMid − mid) * MOMENTUM_POLY_SPREAD_WEIGHT
```

Then:

```
adjustedProb = clamp(mid + depthAdj + directedMomentum + spotAdj + polyAdj, 0.01, 0.99)
buyPrice     = implied ask on chosen side
fee          = ceil(0.07 * buyPrice * (1 − buyPrice) * 100) / 100
cost         = buyPrice + fee
winProb      = adjustedProb if YES else 1 − adjustedProb
EV           = winProb * (1 − cost) − (1 − winProb) * cost
edgePct      = (EV / cost) * 100
```

Minimum edge: `MOMENTUM_MIN_EDGE_PCT` (default 3). Failures increment `skipped.lowEdge`.

#### Final build filters (`buildDirectionalSignal`)

| Check              | Config                                                             | Default        |
| ------------------ | ------------------------------------------------------------------ | -------------- |
| Buy price range    | `MOMENTUM_MIN_ENTRY_IMPLIED_ASK`, `MOMENTUM_MAX_ENTRY_IMPLIED_ASK` | `0.55`, `0.88` |
| Counterparty depth | `MOMENTUM_MIN_COUNTERPARTY_DEPTH`                                  | `8`            |
| Spread             | `MOMENTUM_MAX_SPREAD`                                              | `0.06`         |

Failures increment `skipped.buildFail`.

#### Position sizing

**Entry still requires** `edgePct ≥ minEdge` (plus cheap-entry / top-up multipliers where applicable). **How many contracts** between `MOMENTUM_MIN_POSITION_SIZE` and `MAX_POSITION_SIZE` is configurable:

- **`edge` (default, legacy):** scale from excess edge above min:

```
scale = clamp((edgePct − minEdgePct) / 20, 0, 1)
size  = MOMENTUM_MIN_POSITION_SIZE + scale * (MAX_POSITION_SIZE − MOMENTUM_MIN_POSITION_SIZE)
```

- **`trend_spread`:** blend **trend strength** (0–1, same strength passed into EV on the main path) and **inverse combined spread** normalized by `MOMENTUM_MAX_SPREAD` when it is &gt; 0, else by `MOMENTUM_POSITION_SIZING_SPREAD_REF` (default `0.15`). Weights: `MOMENTUM_POSITION_SIZING_TREND_WEIGHT` vs spread. On the opening-snipe / always-open favorite path, strength is **dominance over max(implied YES ask, implied NO ask)**, not the main path’s `upStrength` / `downStrength`.

Entry **`activityLogs`** rows include `context.sizingStrength` and `context.combinedSpreadAtEntry` for offline `npm run analyze:trades` counterfactuals (`positionSizingRetro` in `trade-analysis.json`).

If Coinbase spot exists for the prefix, **ATR scaling**:

```
atrFactor = spot.atr / spot.spotPrice
size *= max(0.3, 1 / (1 + atrFactor))
```

Then `round(size)` → `suggestedPositionSize` on the signal.

### 1.5 Execution (`executor.ts`)

Directional trades use `suggestedPositionSize ?? MAX_POSITION_SIZE`, FOK:

```
contracts = floor(positionSize / buyPrice)
totalCost = contracts * (buyPrice + fee)
```

Risk checks (`risk.ts`): max open positions, capital limit, daily loss limit, paper balance.

### 1.6 Diagnostics

Each cycle logs: `Evaluated X/Y candidates → N signals` plus the `skipped` object (all counters above). Entry reasons on trades include trend stats and, when spot is used, `spot=… strike=…`; when Polymarket matched, a short `polyY=… kMid=…` tag. The strategy also emits per-candidate warning logs prefixed with `[BUY-DEFERRAL-REASON]` for common rejection paths (edge too low, spread too wide, top-up/time-window gates, high-edge defer, etc.).

---

## 2. Exit Logic (How We Sell)

Controlled by `EXIT_MONITOR_ENABLED` (default `true`). Only **single-sided**
positions (YES xor NO contracts) are monitored (`exit-monitor.ts`). If both
sides have contracts after a **hedge**, the position is no longer directional;
it is held until **settlement** (no further exit sells from this loop).

### 2.1 ROI calculation

```
sellFeePerContract      = ceil(0.07 * sellPrice * (1 − sellPrice) * 100) / 100
sellProceedsPerContract = sellPrice − sellFeePerContract
costPerContract         = totalCost / contracts
netProfitPerContract    = sellProceedsPerContract − costPerContract
netProfitPct            = (netProfitPerContract / costPerContract) * 100
```

Peak ROI per ticker is stored in Firestore (`priceHistory` doc merge) and updated each check.

### 2.2 Exit conditions (evaluation order in `checkExits`)

Each check runs only if no exit reason is set yet (except reversal, which has a hedge side-path).

| Step | Condition | Config | Default |
| ---- | --------- | ------ | ------- |
| 1 | **Time exit** (force sell) | `EXIT_CLOSE_DEADLINE_MINUTES` | `3` |
| 2 | **Reversal** | Multiple gates — §2.2.1 | — |
| 3 | **Early take-profit** (spot-confirmed) | `EXIT_EARLY_TP_*` — §2.2.2 | disabled by default |
| 4 | **Early cut-loss** (spot-confirmed) | `EXIT_EARLY_CL_*` — §2.2.2 | disabled by default |
| 5 | **Stop loss** | `EXIT_STOP_LOSS_PCT` | `18` |
| 6 | **Trailing stop** | `EXIT_TRAIL_MIN_PEAK_PROFIT_PCT`, `EXIT_TRAIL_GIVEBACK_PCT_POINTS` | `2`, `5` |
| 7 | **Take profit** | `EXIT_MIN_PROFIT_PCT`, `EXIT_TP_DECLINING_SNAPSHOTS` | `1.5`, `4` |

#### 2.2.1 Reversal gates (all must pass)

| Gate | Config | Default | Role |
|------|--------|---------|------|
| Min hold | `EXIT_REVERSAL_MIN_HOLD_MS` | `120000` (2 min) | No reversal exit until position age ≥ this (`0` disables). |
| Window size | `EXIT_REVERSAL_MIN_SNAPSHOTS` | `8` | Price-history points in `impliedYesTrendStrength`. |
| Step noise | `EXIT_REVERSAL_MIN_PRICE_MOVE` | `0.002` | Larger than entry `MOMENTUM_MIN_PRICE_MOVE` so tiny flicker doesn’t count. |
| Adverse strength | `EXIT_REVERSAL_TREND_STRENGTH` | `0.72` | Share of steps in the window against your side (up vs down on implied YES). |
| Net move | `EXIT_REVERSAL_MIN_DISPLACEMENT` | `0.012` | Implied YES must move at least this much **against** you over the window (`0` disables). YES held: `displacement ≤ −min`; NO held: `displacement ≥ +min`. |

Reversal uses `impliedYesTrendStrength` from `strategies/momentum-trend.ts` with the exit-specific `EXIT_REVERSAL_MIN_PRICE_MOVE` and longer snapshot window.

### 2.2.2 Early exits (new)

These run **after reversal** and before stop-loss/trailing/take-profit.

#### Early take-profit (`early_take_profit`)

All must pass:

- `EXIT_EARLY_TP_ENABLED = true`
- Held-leg bid `sellPrice >= EXIT_EARLY_TP_PRICE` (default `0.95`)
- Not too close to expiry:
  `!isWithinCloseDeadline(marketCloseAt, EXIT_EARLY_TP_MIN_MINUTES_LEFT)` (default `8`)
- Spot confirms likely winner and is near strike:
  - side confirmation via strike (`spot > strike` for YES, `< strike` for NO)
  - `abs(spot - strike)/strike * 100 <= EXIT_EARLY_TP_MAX_SPOT_DISTANCE_PCT`

#### Early cut-loss (`early_cut_loss`)

All must pass:

- `EXIT_EARLY_CL_ENABLED = true`
- Held-leg bid `sellPrice <= EXIT_EARLY_CL_PRICE` (default `0.05`)
- Not too close to expiry:
  `!isWithinCloseDeadline(marketCloseAt, EXIT_EARLY_CL_MIN_MINUTES_LEFT)` (default `8`)
- Spot confirms likely loser (opposite of held side) and not near strike
  (`EXIT_STOP_LOSS_SPOT_PROXIMITY_PCT` guard still applies).

### 2.3 Late-game hedge (inside reversal branch)

When reversal would fire **and** all of the following hold:

- `EXIT_HEDGE_ENABLED` (default `true`)
- `marketCloseAt` is within `EXIT_HEDGE_MAX_MINUTES_TO_CLOSE` (default `5`) — same “minutes until close” semantics as `isWithinCloseDeadline`
- `netProfitPct < 0` (unrealized loss on the held leg)
- Position is still single-sided (not already hedged)

the bot attempts a **FOK buy on the opposite side** instead of selling the
losing leg:

- **Implied buy price** uses the complementary best bid: buying YES uses
  `1 − bestNoBid`, buying NO uses `1 − bestYesBid` (crossing from the other
  leg’s book).
- **Break-even contracts**: `ceil(totalCost / (1 − buyPrice − takerFee))` so
  that, if the hedge side wins at settlement, gross payout can cover all
  sunk cost including the new leg.
- **Target size**: that count × `EXIT_HEDGE_SIZE_MULTIPLIER` (default `1.5`).
- **Gates**: `RiskManager.canTrade`, and counterparty depth on the reference
  bid must cover `targetContracts`.

On fill: `savePosition` merges contracts and `totalCost`, `saveTrade` records
`strategy: "hedge"` with an explanatory `entryReason`, and the loop
`continue`s (no sell). On miss: falls through to ordinary reversal **sell**.

### 2.4 Settlement after a hedge

`checkSettlements` computes one P&L for the **position**:

- YES settles: `yesContracts × $1 − totalCost`
- NO settles: `noContracts × $1 − totalCost`

All open trade rows for that ticker are marked settled; if there is more than
one open trade (original + hedge), aggregate P&L is stored only on the single-trade case — see `docs/BACKEND.md` §9.

---

## 3. Limitations and residual risks

### 3.1 Mitigated by Coinbase (when enabled and `floor_strike` present)

- Independent spot price vs Kalshi book.
- Strike distance and short-horizon spot momentum feed `adjustedProb`.
- ATR scales down position size in volatile regimes.
- Optional hard filter: spot direction must agree with Kalshi trend.

### 3.2 Polymarket matching caveats

- **Heuristic match**: Keyword + optional close-time alignment does not guarantee the same economic event as the Kalshi contract; treat disagreement filters and `polyAdj` as soft signals unless you validate mappings.
- **Resolution timing**: With `POLY_MARKET_MAX_CLOSE_DELTA_HOURS=0` (default), Polymarket questions with distant `endDate` can still match short Kalshi 15m markets sharing the same asset keywords.

### 3.3 Still important limitations

- **Hedge risk**: If the market settles back on your **original** side after you hedged, you pay for both legs and can lose more than an early exit. Hedge also consumes extra capital and is skipped when risk or depth checks fail.
- **Strike data**: Spot edge terms apply only when Kalshi returns a usable `floor_strike`. Markets without it run Kalshi-only EV (aside from ATR sizing if spot exists).
- **Short Kalshi window**: Five snapshots (~50 s) remains noisy; Coinbase adds a separate 1m window but does not replace the need for longer Kalshi history if you want smoother filters.
- **No regime classifier**: Still trend-following only; no explicit ranging vs trending mode.
- **Thin Kalshi books**: Depth thresholds are binary; very wide spreads or low liquidity can still dominate outcomes.
- **Mapping gaps**: `KXCRYPTO` and other bundled series are not in `KALSHI_PREFIX_TO_COINBASE` unless extended.

---

## 4. External data configuration

### 4.1 Coinbase (spot)

| Env / config                              | Role                                       | Default                               |
| ----------------------------------------- | ------------------------------------------ | ------------------------------------- |
| `COINBASE_API_KEY`, `COINBASE_API_SECRET` | Advanced Trade REST auth                   | empty                                 |
| `COINBASE_ENABLED`                        | Master switch                              | `true` if both keys set, else `false` |
| `MOMENTUM_SPOT_DISTANCE_WEIGHT`           | Weight on strike-normalized distance       | `0.10`                                |
| `MOMENTUM_SPOT_MOMENTUM_WEIGHT`           | Weight when spot momentum aligns with side | `0.05`                                |
| `MOMENTUM_ATR_MAX_SKIP_MULTIPLE`          | Skip if relative ATR too high vs min ask   | `0` (off)                             |
| `MOMENTUM_SPOT_CONFIRMATION_REQUIRED`     | Require spot momentum sign = side          | `false`                               |

### 4.2 Polymarket (cross-check)

| Env / config                               | Role                                                        | Default                                      |
| ------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------- |
| `POLY_MARKET_API_KEY`                      | L2 API key (reserved; public fetch does not require it)     | empty                                        |
| `POLY_MARKET_API_SECRET`                   | L2 API secret                                               | empty                                        |
| `POLY_MARKET_PASSPHRASE`                   | L2 passphrase                                               | empty                                        |
| `POLY_MARKET_ENABLED`                      | Master switch                                               | `true` if all three set, else `false`        |
| `POLY_MARKET_GAMMA_MAX`                    | Max Gamma markets to scan per cycle                         | `400`                                        |
| `POLY_MARKET_MAX_CLOSE_DELTA_HOURS`        | Max \|Kalshi close − Poly end\|; `0` = no time filter       | `0`                                          |
| `POLY_MARKET_MIN_LIQUIDITY`                | Minimum Gamma `liquidityNum` (if present)                   | `0`                                          |
| `POLY_MARKET_PREFER_CLOB_MID`              | Use CLOB book mid vs Gamma outcome prices                   | `true`                                       |
| `MOMENTUM_POLY_SPREAD_WEIGHT`              | Scale `(polyYesMid − kalshiYesMid)` into EV `adjustedProb`  | `0.12`                                       |
| `MOMENTUM_POLY_MAX_DISAGREEMENT`           | Skip if cross-venue YES mid gap exceeds this; `0` = off     | `0`                                          |
| `MOMENTUM_POLY_CONFIRMATION_REQUIRED`      | Require Poly YES mid aligned with side vs Kalshi mid        | `false`                                      |

See `functions/.env.example` for commented templates.

---

## 5. Exit hedge configuration

| Env / config                      | Default | Role                                                     |
| --------------------------------- | ------- | -------------------------------------------------------- |
| `EXIT_HEDGE_ENABLED`              | `true`  | Turn late-game hedge on or off                           |
| `EXIT_HEDGE_MAX_MINUTES_TO_CLOSE` | `5`     | Only hedge when this close to `marketCloseAt`            |
| `EXIT_HEDGE_SIZE_MULTIPLIER`      | `1.5`   | Contracts above break-even (aim for recovery vs scratch) |

### 5.1 New momentum + early-exit knobs

| Env / config | Default | Role |
| --- | --- | --- |
| `MOMENTUM_TOP_UP_ENABLED` | `false` | Allow additional entries on an existing ticker |
| `MOMENTUM_TOP_UP_COOLDOWN_MS` | `60000` | Cooldown between top-up entries |
| `MOMENTUM_TOP_UP_MIN_CYCLES_SINCE_OPEN` | `5` | Min scan cycles after first open before top-up |
| `MOMENTUM_TOP_UP_MIN_MS_SINCE_FIRST_OPEN` | `300000` | Time-based top-up unlock |
| `MOMENTUM_TOP_UP_MAX_MINUTES_TO_CLOSE` | `8` | Only top-up late in market life (`0` = off) |
| `MOMENTUM_TOP_UP_MAX_COUNT` | `1` | Max additional entries per position |
| `MOMENTUM_TOP_UP_EDGE_MULTIPLIER` | `1.5` | Tighten edge requirement for top-ups |
| `MOMENTUM_TOP_UP_TREND_MULTIPLIER` | `1.3` | Tighten trend requirement for top-ups |
| `MOMENTUM_TOP_UP_MIN_SPOT_VS_STRIKE_PCT` | `0.2` | Require spot to clear strike by this % in trade direction |
| `MOMENTUM_HIGH_EDGE_DEFER_ENABLED` | `true` | Master switch for early-market high-edge deferral |
| `MOMENTUM_HIGH_EDGE_DEFER_MIN_EDGE_PCT` | `20` | Edge floor to consider deferral |
| `MOMENTUM_HIGH_EDGE_DEFER_MAX_MARKET_AGE_MINUTES` | `3` | Only defer during opening minutes |
| `MOMENTUM_HIGH_EDGE_DEFER_MIN_SPREAD` | `0.04` | "Wide spread" threshold for deferral |
| `MOMENTUM_HIGH_EDGE_DEFER_THIN_HISTORY_EXTRA` | `0` | Extra snapshots above `MOMENTUM_MIN_SNAPSHOTS` to still treat as thin |
| `EXIT_EARLY_TP_ENABLED` | `false` | Enable early take-profit branch |
| `EXIT_EARLY_TP_PRICE` | `0.95` | Bid level that can trigger early TP |
| `EXIT_EARLY_TP_MIN_MINUTES_LEFT` | `8` | Do not early-TP too close to close |
| `EXIT_EARLY_TP_MAX_SPOT_DISTANCE_PCT` | `0.03` | Require spot to be very near strike for early TP |
| `EXIT_EARLY_CL_ENABLED` | `false` | Enable early cut-loss branch |
| `EXIT_EARLY_CL_PRICE` | `0.05` | Bid level that can trigger early CL |
| `EXIT_EARLY_CL_MIN_MINUTES_LEFT` | `8` | Do not early-CL too close to close |

---

## 6. Improving win probability (beyond current code)

Ideas aligned with the architecture above:

- **Extend prefix mapping** for every Kalshi crypto series you actually trade; verify `floor_strike` units match Coinbase spot (USD).
- **WebSocket spot feed** (`coinbase-api` `WebsocketClient`, `advTradeMarketData` topics `ticker` / `candles`) to reduce REST latency and rate-limit risk.
- **Tighter Polymarket matching**: Slug or event-ID alignment, human-curated maps, or embeddings instead of pure keyword overlap.
- **Volatility regime**: Use longer Coinbase candles (5m/15m) for ATR or realized vol to gate entries when the 15m window is chaotic.
- **News / funding**: Optional APIs (e.g. CryptoPanic, perp funding) to pause or bias during high-impact windows — not wired today.

For operational tuning without new code: widen `MAX_MINUTES_TO_CLOSE`, lower `MOMENTUM_MIN_TREND_STRENGTH` or `MOMENTUM_MIN_EDGE_PCT` slightly, or disable `MOMENTUM_SPOT_CONFIRMATION_REQUIRED` if it filters too aggressively.

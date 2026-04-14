# Momentum strategy — gate execution order

This document describes the **order in which checks run** in `functions/src/strategies/ev-directional.ts` (`custom` strategy). Earlier gates run first; if one fails, later gates are **not** evaluated for that candidate in that cycle.

Per-market and global settings are merged in `withMarketOverrides()` before this loop; see `RiskOverrides` / dashboard scope keys (`KXBTC`, `KXETH`, `KXSOL`, etc.).

Deferrals that use `logBuyDeferral` emit **`[BUY-DEFERRAL-REASON]`** at **warning** severity and append to the cycle’s `buyDeferrals` list (unless noted otherwise).

---

## Shared prefix (every candidate)

These run **before** any branch that builds a directional signal.

| # | Gate | Deferral / skip reason (`logBuyDeferral` message) |
|---|------|---------------------------------------------------|
| 1 | Both sides have a best bid | `missing best bid(s)` |
| 2 | **Existing position** → top-up rules (only if `existingPos`) | `position already open and top-up disabled`, `top-up max count reached`, `top-up too soon`, `top-up outside close window`, `top-up cooldown active`, `top-up side mismatch` |
| 3 | Market open-time window | `market not eligible for trading window` |
| 4 | Minutes-to-close | `invalid minutes-to-close`, `too close to market close`, `too far from market close` |
| 5 | ET-hour toggle list (`disabledEntryHoursEt`) with strict-mode branch | `entry hour disabled (ET)` only when strict mode is OFF for that hour |
| 6a | **If** `maxDirectionalSpread > 0`: directional leg spread on **both** legs vs threshold | `directional spread too wide on both legs (yesLeg=… noLeg=… max=…)` |
| 6b | **Else if** `maxSpread > 0`: combined YES+NO implied spread | `spread too wide (spread=… max=…)` |
| 7 | Polymarket vs Kalshi mid (if Poly enabled + `polymarketMaxDisagreement > 0`) | `polymarket disagreement too high` |
| 8 | ATR vs buy estimate (if Coinbase spot + `atrMaxSkipMultiple > 0`) | `atr skip gate` |

---

## Branch A — `alwaysOpenFavorite`

If `momentum.alwaysOpenFavorite` is **true**, the loop calls `tryFavorite("favorite (always-open)", false)` (subject to `favoriteRetryCooldownMs`) and **`continue`** — the **main trend path below does not run** for that ticker on that cycle.

`tryFavorite` applies its **own** internal order (see **Appendix: `tryFavorite` internal order**). Reason strings are prefixed with the `reason` argument (e.g. `favorite (always-open): …`, `opening favorite: …`).

---

## Branch B — opening snipe

If `alwaysOpenFavorite` is false **and** `openingSnipeEnabled` **and** `priceHistory` has exactly **one** snapshot (`history.length === 1`), the code calls `tryFavorite("opening favorite", true)`. On success it **`continue`**; otherwise execution **falls through** to the main path.

---

## Main path — trend / momentum (default directional flow)

Runs when **not** taking the always-open branch and **not** continuing after a successful opening snipe. Requires `evaluated++` — see code after the opening-snipe block.

`minStrikeDistancePct` is in **the same units as the dashboard** (percentage **points**: e.g. `0.2` means **0.2%** clearance past strike, not 20%). Spot vs strike uses `((spot − strike) / strike) × 100` as `distPct`. When **`autoStrikeDistance`** is on, the threshold is `max(minStrikeDistancePct, autoStrikeDistanceAtrMultiple × ATR%)` where **ATR%** = `(ATR / spot) × 100` from Coinbase (1m ATR vs spot). During toggled ET hours, if `entryHoursStrictModeEnabled` is true, the effective threshold becomes `max(baseResolvedThreshold, entryHoursStrictMinStrikeDistancePct)`.

| # | Gate | `logBuyDeferral` reason |
|---|------|-------------------------|
| 1 | Trend object from `impliedYesTrendStrength` | `insufficient trend history` |
| 2 | `minDisplacement` vs `abs(displacement)` | `displacement too low` |
| 3 | `minTrendStrength` (× top-up multiplier if top-up) | `trend strength below threshold` |
| 4 | Chosen side vs **net** displacement sign | `direction vs displacement mismatch` — if both `upStrength` and `downStrength` meet the threshold, **side** is the **stronger** of the two; then `displacement` (last − first implied YES in the window) must not contradict that side (YES ⇒ displacement ≥ 0, NO ⇒ displacement ≤ 0). |
| 5 | Spot vs strike (fixed or auto ATR-scaled; see above) | `min strike distance not met` |
| 6 | Top-up blocked by spot vs strike (`topUpMinSpotVsStrikePct`) | `top-up spot vs strike gate` |
| 7 | Loss cooldown on side | `loss cooldown after prior loss` |
| 8 | `spotConfirmationRequired` | `spot momentum confirmation failed` |
| 9 | RSI exhaustion | `RSI exhaustion (YES side)` / `RSI exhaustion (NO side)` |
| 10 | `volumeMinTrendForEntry` | `volume trend below minimum` |
| 11 | EMA cross confirmation | `EMA cross confirmation failed` |
| 12 | `polymarketConfirmationRequired` | `polymarket confirmation failed (YES)` / `(NO)` |
| 13 | Invalid implied asks `<= 0` | `invalid implied ask (non-positive)` (`skipped.invalidImplied`) |
| 14 | Cheap-entry extra trend bar | `cheap entry: trend strength too weak vs multiplier` |
| 15 | `edgePct` vs `minEdge` (incl. cheap/top-up multipliers) | `edge too low` |
| 16 | `shouldDeferHighEdgeEarlyCycle` | `high-edge early-market defer` |
| 17 | `buildDirectionalSignal` returns null | `buildDirectionalSignal failed` (`skipped.buildFail`) |

**Position sizing (after the edge gate):** `minEdge` only gates; contract count uses either legacy edge-based scaling or **`trend_spread`** (trend strength + inverse combined spread). See **Position sizing** under `STRATEGY.md` §1.4.

---

## After signals leave the strategy

The trading engine runs **risk** (`canTrade`), then **executor** (balance checks in live mode), etc. Those are **not** part of `ev-directional.ts` but apply before an order hits Kalshi.

---

## Appendix — `tryFavorite` internal order

Used by **always-open favorite** and **opening snipe** paths. Order inside the helper (each failure logs with prefix `${reason}:` except where noted):

1. Opening dominance vs `openingMinDominance` → `${reason}: dominance too low`
2. Strike distance (`minStrikeDistancePct`, optional auto ATR scaling, optional strict-hour override) → `${reason}: min strike distance not met`
3. `topUpBlockedBySpotVsStrike` → `${reason}: top-up spot vs strike gate`
4. `lossCooldownBlocksSide` → `${reason}: loss cooldown after prior loss`
5. RSI exhaustion → `${reason}: RSI exhaustion (YES side)` / `(NO side)`
6. Volume trend → `${reason}: volume trend below minimum`
7. Polymarket confirmation (if required) → `${reason}: polymarket confirmation failed (YES)` / `(NO)`
8. Edge vs `minEdge` (cheap entry multiplier) → `${reason}: edge too low`
9. High-edge early defer → `${reason}: high-edge early-market defer`
10. `buildDirectionalSignal` → `${reason}: buildDirectionalSignal failed` or signal pushed

In **`trend_spread`** position-sizing mode, strength for sizing is **dominance / max(impliedYesAsk, impliedNoAsk)** (not main-path `upStrength` / `downStrength`).

---

## Quick answer: `insufficient trend history` vs `displacement too low`

**`insufficient trend history` runs first.** Displacement is read from `trend`; if `impliedYesTrendStrength` returns `null`, the code never evaluates displacement.

# Momentum strategy — gate execution order

This document describes the **order in which checks run** in `functions/src/strategies/ev-directional.ts` (`custom` strategy). Earlier gates run first; if one fails, later gates are **not** evaluated for that candidate in that cycle.

Per-market and global settings are merged in `withMarketOverrides()` before this loop; see `RiskOverrides` / dashboard scope keys (`KXBTC`, `KXETH`, `KXSOL`, etc.).

---

## Shared prefix (every candidate)

These run **before** any branch that builds a directional signal.

| # | Gate | Deferral / skip reason (typical) |
|---|------|-----------------------------------|
| 1 | Both sides have a best bid | `missing best bid(s)` |
| 2 | **Existing position** → top-up rules (only if `existingPos`) | `position already open and top-up disabled`, `top-up max count reached`, `top-up too soon`, `top-up outside close window`, `top-up cooldown active`, `top-up side mismatch` |
| 3 | Market open-time window | `market not eligible for trading window` |
| 4 | Minutes-to-close | `invalid minutes-to-close`, `too close to market close`, `too far from market close` |
| 5 | Combined implied spread | `spread too wide (spread=… max=…)` |
| 6 | Polymarket vs Kalshi mid (if Poly enabled + `polymarketMaxDisagreement > 0`) | `polymarket disagreement too high` |
| 7 | ATR vs buy estimate (if Coinbase spot + `atrMaxSkipMultiple > 0`) | `atr skip gate` |

---

## Branch A — `alwaysOpenFavorite`

If `momentum.alwaysOpenFavorite` is **true**, the loop calls `tryFavorite("favorite (always-open)", false)` (subject to `favoriteRetryCooldownMs`) and **`continue`** — the **main trend path below does not run** for that ticker on that cycle.

`tryFavorite` applies its **own** internal order (dominance → strike distance → top-up vs strike → loss cooldown → RSI → volume → Poly confirm → edge → high-edge defer → `buildDirectionalSignal`). See **Appendix: `tryFavorite` internal order**.

---

## Branch B — opening snipe

If `alwaysOpenFavorite` is false **and** `openingSnipeEnabled` **and** `priceHistory` has exactly **one** snapshot (`history.length === 1`), the code calls `tryFavorite("opening favorite", true)`. On success it **`continue`**; otherwise execution **falls through** to the main path.

---

## Main path — trend / momentum (default directional flow)

Runs when **not** taking the always-open branch and **not** continuing after a successful opening snipe. Requires `evaluated++` — see code after the opening-snipe block.

| # | Gate | Deferral reason (logged) |
|---|------|--------------------------|
| 1 | Trend object from `impliedYesTrendStrength` | `insufficient trend history` |
| 2 | `minDisplacement` vs `abs(displacement)` | `displacement too low` |
| 3 | `minTrendStrength` (× top-up multiplier if top-up) | `trend strength below threshold` |
| 4 | Chosen side vs displacement sign | `direction vs displacement mismatch` |
| 5 | Spot vs strike (`minStrikeDistancePct`) | *(no `logBuyDeferral`; `skipped.strikeDistance`)* |
| 6 | Top-up blocked by spot vs strike | *(no deferral string; `skipped.topUpVsStrike`)* |
| 7 | Loss cooldown on side | *(no deferral; `skipped.cooldown`)* |
| 8 | `spotConfirmationRequired` | *(debug only; `skipped.spotConfirm`)* |
| 9 | RSI exhaustion | *(no deferral; `skipped.rsiExhaustion`)* |
| 10 | `volumeMinTrendForEntry` | *(no deferral; `skipped.volumeDecline`)* |
| 11 | EMA cross confirmation | *(no deferral; `skipped.emaCrossFail`)* |
| 12 | `polymarketConfirmationRequired` | *(no deferral; `skipped.polyConfirm`)* |
| 13 | Invalid implied asks `<= 0` | silent `continue` |
| 14 | Cheap-entry extra trend bar | *(no deferral; `skipped.cheapEntryWeakTrend`)* |
| 15 | `edgePct` vs `minEdge` (incl. cheap/top-up multipliers) | `edge too low` |
| 16 | `shouldDeferHighEdgeEarlyCycle` | `high-edge early-market defer` |
| 17 | `buildDirectionalSignal` | `buildDirectionalSignal failed` only in `tryFavorite`; main path pushes signal or increments `skipped.buildFail` with no deferral log |

**Note:** Steps 5–12 on the main path **do not** all call `logBuyDeferral` today; only some produce `[BUY-DEFERRAL-REASON]` lines. Counters in `skipped` still increment.

---

## After signals leave the strategy

The trading engine runs **risk** (`canTrade`), then **executor** (balance checks in live mode), etc. Those are **not** part of `ev-directional.ts` but apply before an order hits Kalshi.

---

## Appendix — `tryFavorite` internal order

Used by **always-open favorite** and **opening snipe** paths. Order inside the helper:

1. Opening dominance vs `openingMinDominance` → `${reason}: dominance too low`
2. Strike distance (`minStrikeDistancePct`) — returns false, `skipped.strikeDistance`
3. `topUpBlockedBySpotVsStrike` — `skipped.topUpVsStrike`
4. `lossCooldownBlocksSide` — `skipped.cooldown`
5. RSI exhaustion — `skipped.rsiExhaustion`
6. Volume trend — `skipped.volumeDecline`
7. Polymarket confirmation (if required) — `skipped.polyConfirm`
8. Edge vs `minEdge` (cheap entry multiplier) → `${reason}: edge too low`
9. High-edge early defer → `${reason}: high-edge early-market defer`
10. `buildDirectionalSignal` → `${reason}: buildDirectionalSignal failed` or signal

---

## Quick answer: `insufficient trend history` vs `displacement too low`

**`insufficient trend history` runs first.** Displacement is read from `trend`; if `impliedYesTrendStrength` returns `null`, the code never evaluates displacement.

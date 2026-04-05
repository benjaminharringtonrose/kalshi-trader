# Opening Snipe — Implementation Plan

Enable early entries on markets that open with heavy one-sided orderbook participation, catching strong directional moves before the price runs away.

## Problem

With `minMinutesAfterOpen = 5`, no entries are possible until a third of a 15-minute market's lifetime has passed. By then, strong opening moves have already priced in and the edge is gone. The existing `openingSnipeEnabled` feature is designed for this but is currently **disabled and blocked** by the after-open delay.

## Changes

### 1. Lower `minMinutesAfterOpen` from 5 → 0

**File:** `functions/src/config.ts`

```typescript
minMinutesAfterOpen: optionalNum("MIN_MINUTES_AFTER_OPEN", 0),
```

This removes the blanket delay. The regular trend path still self-delays via `minSnapshots = 5` (~50 seconds of data), so it naturally won't fire early. Only the snipe path benefits.

### 2. Enable `openingSnipeEnabled`

**File:** `functions/src/config.ts`

```typescript
openingSnipeEnabled: optionalBool("MOMENTUM_OPENING_SNIPE_ENABLED", true),
```

This activates the `tryFavorite("opening favorite")` path in `momentum.ts` which fires when `history.length === 1` (first snapshot for a market).

### 3. Raise `openingMinDominance` from 0.02 → 0.05

**File:** `functions/src/config.ts`

```typescript
openingMinDominance: optionalNum("MOMENTUM_OPENING_MIN_DOMINANCE", 0.05),
```

Requires a 5¢+ separation between implied YES and NO asks before the snipe fires. At 0.02 (current), a 2¢ lean could trigger — that's noise. At 0.05, one side must be clearly dominant.

### 4. (Optional) Increase `minCounterpartyDepth` for snipe entries

Consider adding a separate, higher depth gate for snipe entries (e.g., 15–20 contracts) to ensure the orderbook has real participation at open. This would require a small code change in `tryFavorite` in `momentum.ts`. The current gate of 12 contracts already runs through `buildDirectionalSignal`, which may be sufficient.

## Safety Net

Even with immediate entry, every snipe signal still passes through:

| Gate | Value | What it checks |
|------|-------|----------------|
| `minEdgePct` | 3% | Computed EV edge must exceed 3% |
| `minCounterpartyDepth` | 12 | Other side has 12+ contracts (real liquidity) |
| `maxSpread` | 0.06 | Spread ≤ 6¢ (not a thin book) |
| `minEntryImpliedAsk` | 0.55 | Buy price ≥ 55¢ (not a cheap tail) |
| `maxEntryImpliedAsk` | 0.88 | Buy price ≤ 88¢ (not an expensive lock) |
| `lossCooldownMs` | 120s | Same-direction cooldown after a loss |

## How to Roll Back

All three changes are env-var controlled. To disable without redeploying:

```env
MIN_MINUTES_AFTER_OPEN=5
MOMENTUM_OPENING_SNIPE_ENABLED=false
MOMENTUM_OPENING_MIN_DOMINANCE=0.02
```

## Execution Timeline

A 15-minute crypto market with these changes:

| Time | What happens |
|------|-------------|
| T+0s | Market opens, scanner picks it up |
| T+10s | First snapshot recorded (`history.length = 1`). Snipe path checks dominance + EV edge → enters if strong signal |
| T+50s | 5 snapshots accumulated. Regular trend path now active for any market the snipe skipped |
| T+13:00 | Last possible entry (`minMinutesBeforeClose = 2`) |
| T+15:00 | Market settles |

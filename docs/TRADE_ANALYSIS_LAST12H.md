# Trade Analysis (Last 12 Hours)

Generated: 2026-04-07 (UTC)  
Source window: trades with `createdAt >= 2026-04-07T00:20:48.630Z`  
Data source: Firestore `trades` + related `activityLogs`

## Executive Findings

- 60 trades were opened in the window; 57 are settled and 3 remain open.
- Net settled P&L is **-$136.63** over the 57 settled trades.
- Win rate is high (**73.7%**), but losers are much larger than winners:
  - Average win: **+$5.47**
  - Average loss: **-$24.41**
- Losses are highly concentrated in a few tickers, especially HYPE and DOGE.

## Why We Lost Despite Good Win Rate

The core pattern is a **payoff asymmetry** problem:

- Many small wins are offset by fewer, much larger losses.
- The worst single losses are from relatively large position sizes (20-55 contracts) that settled against the held side.
- Exit logs in this window are all stop-loss exits and are concentrated in HYPE.

In short: the bot is still finding many "correct-ish" entries, but the cost of being wrong is too high on certain markets and sizing regimes.

## Breakdown by Market Prefix

- `KXHYPE`: 12 trades, **-$102.30**, win rate 41.7%
- `KXDOGE`: 7 trades, **-$44.55**, win rate 71.4%
- `KXBTC`: 3 trades, **-$20.02**, win rate 66.7%
- `KXXRP`: 6 trades, **-$5.71**, win rate 83.3%
- `KXETH`: 13 trades, **-$0.46**, win rate 76.9%
- `KXSOL`: 15 trades, **+$31.65**, win rate 93.3%

Observations:
- HYPE and DOGE account for nearly all of the drawdown in this sample.
- SOL is working well and is carrying positive performance.

## Exit Behavior (from Activity Logs)

- 6 explicit exits were logged in the window.
- All 6 were `exit:stop_loss`.
- Combined stop-loss P&L: **-$21.77** (avg **-$3.63** each).
- All 6 stop-loss exits were on HYPE tickers.

Important nuance:
- Most loss came from **settlement losses** (not explicit exit rows) rather than stop-loss exits.
- This suggests entries that are too fragile to hold to expiry in certain market regimes.

## High-Risk Entry Patterns Seen in Losing Trades

From the worst settled trades in this sample:

- Several large losers had entry prices in lower-liquidity / higher-volatility regions (notably low-price buckets around 0.55-0.65).
- Some entries include suspicious spot/strike telemetry in reasons (examples include `spot=0 strike=0` and `spot=1 strike=1`), which suggests low-quality confirmation inputs in some symbols.
- A few large losses came from very high contract counts (e.g., 40-55), magnifying downside when wrong.
- Mid edge buckets (5-20) were net negative in this window despite decent win rates, which suggests edge quality calibration drift.

## Suggested Pre-Trade Blocks (to prevent these losses)

These are the highest impact guardrails to add/tighten before entry:

1. **Keep HYPE fully blocked for trading**  
   - This sample strongly supports the exclusion (`KXHYPE` was the largest drag by far).

2. **Add symbol-level kill switch by rolling P&L**  
   - If a symbol/prefix loses more than a threshold over a rolling window (e.g., 2h/4h), pause new entries for that symbol for N cycles.
   - Example: pause ticker prefix if rolling P&L < `-$30` or win rate < `45%` over last 10 settled.

3. **Block entries when spot/strike quality is bad**  
   - Do not allow entries when spot or strike is missing/placeholder-like (`<= 0`, or unreliable parse).
   - For directional markets, require valid non-zero spot+strike before evaluation.

4. **Cap contracts tighter for high-volatility/low-price entries**  
   - Add stricter max size when entry price is in lower bucket (e.g., below 0.65) or when spread/depth is weak.
   - This directly addresses oversized downside tails.

5. **Add pre-entry adverse-move gate (micro confirmation)**  
   - Require favorable move persistence for 2 consecutive cycles (not just one snapshot) before entry/top-up.
   - This can reduce "late trend" fills that reverse quickly.

6. **Entry no-trade after repeated stop-losses on same prefix**  
   - If >=2 stop-loss exits on same prefix within 60-90 minutes, block that prefix temporarily.

## Concrete Next Steps

- Validate that HYPE exclusion is active in runtime config and deployed revision.
- Add a prefix-level rolling performance guard in strategy selection (before order sizing).
- Harden spot/strike validation in momentum candidate gating.
- Add a dynamic size multiplier using entry price bucket + spread/depth quality.
- Re-run this same 12h report after those changes to confirm whether average loss size compresses.

## Notes

- This report analyzed trades **opened** in the last 12 hours and linked them to related activity logs.
- Some losses are from settlement outcomes where no explicit exit row exists; those are still included in P&L totals.

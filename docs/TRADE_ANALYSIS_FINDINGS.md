# Trade analysis findings

Generated from `reports/trade-analysis.json` (`generatedAt`: **2026-04-07T01:32:51Z**). Re-run `npm run analyze:trades` after changes and replace this file or add a dated section.

---

## Executive summary

- **140** settled trades, **73.6%** win rate, but **total P&L ≈ −$104.76** and **avg P&L ≈ −$0.75/trade**.
- Pattern is **asymmetric payoff**: average **win ~+$7.27** vs average **loss ~−$23.08** — a few large losers dominate despite a high hit rate.
- **Reported edge % does not rank outcomes well**: losers average **higher** edge (~~13.3%) than winners (~~12.1%).

---

## High-priority concerns

### 1. Small wins, large losses (risk shape)

Expectancy is negative because **losses are ~3× larger than wins** on average. Any tuning that only improves win rate without **capping loss size** or **improving exit/settlement skew** may not fix P&L.

**Ideas:** position sizing vs entry price, max loss per trade, exit policy review (currently almost everything appears settlement-held — see below).

### 2. Mid “edge” bucket (15–20%) is the main drag


| Edge bucket   | Count  | Win rate  | Total P&L   |
| ------------- | ------ | --------- | ----------- |
| [10, 15)%     | 43     | 79.1%     | **+$126.4** |
| **[15, 20)%** | **38** | **65.8%** | **−$231.9** |
| [20+,)%       | 10     | 70.0%     | ~+$1.8      |


The script’s `edgeHighLowNote` is directionally right: **high reported edge (15% band) coincides with the worst dollars**, not the best. Treat **model edge at entry** as **miscalibrated** in that band (overconfidence, wrong features, or adverse selection into “obvious” favorites).

**Ideas:** tighten filters when edge is 15–20%, require extra confirmation (spot/strike, displacement, time-to-close), or re-fit how `edgePct` is computed for those markets.

### 3. YES leg underperforms NO (directional)


| Side | Count | Win rate | Total P&L   | Avg P&L    |
| ---- | ----- | -------- | ----------- | ---------- |
| YES  | 84    | 67.9%    | **−$214.0** | **−$2.55** |
| NO   | 56    | 82.1%    | **+$109.3** | **+$1.95** |


Losses cluster on **YES** in this sample. Worth checking: **spot vs strike** alignment for YES entries, **15m ETH** dominance in losers, and whether Kalshi YES is systematically expensive vs your thesis.

### 4. Top-ups are much worse than initial entries


| Flavor  | Count | Win rate | Avg P&L     | Total P&L   |
| ------- | ----- | -------- | ----------- | ----------- |
| Top-up  | 7     | 42.9%    | **−$14.74** | **−$103.2** |
| Initial | 133   | 75.2%    | ~−$0.01     | ~−$1.6      |


**Most of the account’s negative P&L sits in seven top-up rows** in this export. The new top-up gates (time/cycles, spot vs strike %) may help going forward; historically, **pyramiding added large downside**.

**Ideas:** lower `topUpMaxCount`, raise `topUpEdgeMultiplier` / `topUpTrendMultiplier`, or pause top-ups until live stats improve.

### 5. Asset prefix: ETH is the outlier

Sorted by total P&L (worst first): **KXETH** (~~37 trades, ~59% WR, **~~−$218**) vs **KXSOL** (~~33 trades, ~82% WR, **~~+$113**). BTC/XRP are smaller negatives.

**Ideas:** asset-specific caps, stricter ETH 15m rules, or temporary ETH throttle while you validate model vs realized.

### 6. Entry timing within the window (7–15m vs 3–7m)

- **7–15m** to close at entry: **131** trades, **~−$145** total.
- **3–7m**: **9** trades, **100%** win rate, **~+$40** total.

This is a **small sample** for the short bucket but suggests **entries deeper into the allowed window** correlate with worse results. Align with `maxMinutesToClose` / entry policy.

### 7. UTC hour effects (noise vs regime)

- **UTC 00–05** and **12–17**: large **negative** total P&L.
- **UTC 06–11** and **18–23**: **positive** total P&L.

Could be **liquidity/vol regime** or **coincidence** with asset/session mix. Use as a **hypothesis** to slice (e.g. ETH-only by hour), not as proof.

### 8. Cheap effective entry prices underperform

Buckets **[0.55, 0.65)** and **[0.65, 0.75)** show **weak** win rates and **negative** P&L vs **[0.75, 0.82)** and **[0.88, 0.95)**. Consistent with **cheap-leg / consensus** risk called out in strategy docs.

---

## Data / telemetry caveats

### No exit rows in `activityLogs`

- `**withExitLog`: 0** for settled trades; **all 140** are `**withoutExitLog`** in the correlation sense (no `exit` row with matching `tradeId`).
- `**exitsByReason**` is empty; `**losingExitsByReason**` and `**exitPeakRoiWinnersVsLosers**` are empty.

So this report **cannot** attribute losses to stop-loss vs reversal vs trail from activity logs — outcomes are **settlement-shaped** in the data. The printed line comparing “held-to-settle (140) vs exited (0)” is **expected** given logging, not evidence that “lack of exit” caused losses by itself.

**Recommendation:** if you want post-mortems on exits, ensure `**exit`** activity logs include `**tradeId**` (and that exit-monitor paths always log).

### Settlement log P&L vs trade P&L

- **Settlement** rows in activity: **133**, total P&L **~−$152.3**.
- **Trade** settled total P&L: **~−$104.8**.

These will not match 1:1 if **multiple trades** share a **ticker/settlement event**, **partial** logging, or **timing** differences. Use **trade-level** P&L as primary; settlements as a cross-check.

### Suspicious `entryReason` rows

Several reasons show `**spot=1 strike=1`**, `**spot=0 strike=0**`, or `**82 strike=82**`-style placeholders. Those may indicate **missing or default strike/spot** in logging for some markets. Worth grepping Firestore / fixing strike extraction for those tickers so analytics and live “% from strike” stay trustworthy.

---

## Worst single outcomes (sanity check)

Largest losses (from report) are **ETH/BTC 15m**, **high reported edge** (16–23%), **entry ~0.69–0.81** — consistent with **large directional YES-style risk** into resolution rather than many small fee cuts.

---

## Suggested next steps (short list)

1. **Treat 15–20% edge band as suspect** — add gates or reduce size until live edge deciles improve.
2. **Review YES-side and ETH 15m** — consider stricter rules or lower size for that combo.
3. **Re-evaluate top-up policy** — sample shows **outsized harm** from few adds.
4. **Instrument exits** with `**tradeId`** on `exit` logs if you want the analyzer’s exit/giveback sections to populate.
5. **Re-run analysis** after a week of changes; compare `byTopUpEntry`, `byHeldSide`, and edge buckets to this baseline.

---

## File reference

- Raw JSON: `functions/reports/trade-analysis.json`
- Analyzer: `functions/src/scripts/analyze-trades.ts`


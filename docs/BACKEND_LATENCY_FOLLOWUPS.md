# Backend latency — follow-up ideas

Items below were **not** implemented; they are safe-ish directions to explore when you want more wall-clock savings without changing strategy math.

## Orderbook fetch path (`scanner.ts`)

- **`ORDERBOOK_MIN_INTERVAL_MS` (default 120 ms)**  
  Sequential `getMarketOrderbook` calls are spaced by this interval to respect rate limits. If monitoring shows headroom (few 429s), **lowering** the value saves time linearly in the number of markets. If 429s rise, keep or raise it.
- **Bounded concurrency for orderbooks**  
Today orderbooks are fetched **one after another** with a throttle. An alternative is a **small worker pool** (e.g. 3–5 concurrent requests) plus optional minimum spacing. Faster when Kalshi allows, but easier to hit rate limits—needs metrics-driven tuning.

## End of trading cycle

- **`getPortfolioApi().getBalance()`**  
  Small cost; could be **overlapped** with other non-dependent work if the cycle is refactored further. Low priority.

## Infrastructure (Firebase)

- **Min instances / reduced cold starts**  
Does not change bot logic but cuts **tail latency** on scheduled or invoked functions. Configure in Firebase/Google Cloud console.

## Already done (reference)

1. **Coinbase + Polymarket + `loadTradesForTradingCycle`** run in **parallel** after price history is built (main path).
2. **Coinbase + Polymarket** run in **parallel** on the entry-hours idle path when there are position candidates.
3. **Price history** Firestore load/save runs with **bounded concurrency** (`PRICE_HISTORY_FIRESTORE_CONCURRENCY` in `trading-engine.ts`).
4. **Entry-hours idle path:** `fetchMarketCandidatesForTickers` runs **per-ticker** `getMarket` + orderbook with **bounded concurrency** (`ENTRY_HOURS_IDLE_TICKER_FETCH_CONCURRENCY` in `trading-engine.ts`).


/** Kalshi taker fee per contract (matches `functions/src/bot/strategies/types.ts`). */
const TAKER_FEE_RATE = 0.07;

export function takerFeePerContract(priceDollars: number): number {
  return (
    Math.ceil(TAKER_FEE_RATE * priceDollars * (1 - priceDollars) * 100) / 100
  );
}

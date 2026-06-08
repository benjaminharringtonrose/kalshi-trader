import type { RootState } from "./store";
import { createSelectorCreator, weakMapMemoize } from "reselect";

const EMPTY_ARRAY: number[] = [];

const createWeakMapSelector = createSelectorCreator({
  memoize: weakMapMemoize,
  argsMemoize: weakMapMemoize,
});

export const selectCryptoTickerByProductId = createWeakMapSelector(
  [
    (state: RootState) => state.cryptoPrices.tickers,
    (_state: RootState, productId: string) => productId,
  ],
  (tickers, productId) => tickers[productId],
);

export const selectCryptoRsiByProductId = createWeakMapSelector(
  [
    (state: RootState, productId: string) =>
      state.cryptoPrices.tickers[productId],
    (state: RootState, productId: string) =>
      state.cryptoPrices.rsiByProductId[productId],
  ],
  (ticker, rsiByProductId) => rsiByProductId ?? ticker?.rsi ?? null,
);

export const selectCryptoMomentumByProductId = createWeakMapSelector(
  [
    (state: RootState, productId: string) =>
      state.cryptoPrices.tickers[productId],
    (state: RootState, productId: string) =>
      state.cryptoPrices.momentum5mByProductId[productId],
  ],
  (ticker, momentumByProductId) =>
    momentumByProductId ?? ticker?.momentum5mPct ?? null,
);

export const selectCryptoSparklineByProductId = createWeakMapSelector(
  [
    (state: RootState) => state.cryptoPrices.sparklineByProductId,
    (_state: RootState, productId: string) => productId,
  ],
  (sparklines, productId) => sparklines[productId] ?? EMPTY_ARRAY,
);

export const selectCryptoPricesConnected = (state: RootState) =>
  state.cryptoPrices.connected;

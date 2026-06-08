import type { RootState } from "./store";
import { createSelectorCreator, weakMapMemoize } from "reselect";

const createWeakMapSelector = createSelectorCreator({
  memoize: weakMapMemoize,
  argsMemoize: weakMapMemoize,
});

export const selectCryptoTickerByProductId = createWeakMapSelector(
  (state: RootState, productId: string) =>
    state.cryptoPrices.tickers[productId],
  (ticker) => ticker,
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
  (state: RootState, productId: string) =>
    state.cryptoPrices.sparklineByProductId[productId],
  (sparkline) => sparkline,
);

export const selectCryptoPricesConnected = (state: RootState) =>
  state.cryptoPrices.connected;

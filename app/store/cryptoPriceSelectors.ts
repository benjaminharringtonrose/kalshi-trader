import type { RootState } from "./store";
import type { TickerData } from "./cryptoPricesSlice";

type CryptoPriceSelector<T> = (state: RootState) => T;

const tickerByProductId = new Map<string, CryptoPriceSelector<TickerData | undefined>>();
const rsiByProductId = new Map<string, CryptoPriceSelector<number | null>>();
const momentumByProductId = new Map<
  string,
  CryptoPriceSelector<number | null>
>();
const sparklineByProductId = new Map<
  string,
  CryptoPriceSelector<number[] | undefined>
>();

/** Stable selector instance per product — only re-renders when that product's ticker changes. */
export function selectCryptoTickerByProductId(
  productId: string,
): CryptoPriceSelector<TickerData | undefined> {
  let selector = tickerByProductId.get(productId);
  if (!selector) {
    selector = (state) => state.cryptoPrices.tickers[productId];
    tickerByProductId.set(productId, selector);
  }
  return selector;
}

export function selectCryptoRsiByProductId(
  productId: string,
): CryptoPriceSelector<number | null> {
  let selector = rsiByProductId.get(productId);
  if (!selector) {
    selector = (state) => {
      const ticker = state.cryptoPrices.tickers[productId];
      return state.cryptoPrices.rsiByProductId[productId] ?? ticker?.rsi ?? null;
    };
    rsiByProductId.set(productId, selector);
  }
  return selector;
}

export function selectCryptoMomentumByProductId(
  productId: string,
): CryptoPriceSelector<number | null> {
  let selector = momentumByProductId.get(productId);
  if (!selector) {
    selector = (state) => {
      const ticker = state.cryptoPrices.tickers[productId];
      return (
        state.cryptoPrices.momentum5mByProductId[productId] ??
        ticker?.momentum5mPct ??
        null
      );
    };
    momentumByProductId.set(productId, selector);
  }
  return selector;
}

export function selectCryptoSparklineByProductId(
  productId: string,
): CryptoPriceSelector<number[] | undefined> {
  let selector = sparklineByProductId.get(productId);
  if (!selector) {
    selector = (state) => state.cryptoPrices.sparklineByProductId[productId];
    sparklineByProductId.set(productId, selector);
  }
  return selector;
}

export const selectCryptoPricesConnected = (state: RootState) =>
  state.cryptoPrices.connected;

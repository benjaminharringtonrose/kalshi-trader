import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export interface TickerData {
  price: number;
  open24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  changePct: number;
  lastUpdated: number;
  /** 14-period RSI from Coinbase 1m candles (refreshed ~1/min). */
  rsi?: number;
}

interface CryptoPricesState {
  tickers: Record<string, TickerData>;
  /** RSI keyed by Coinbase product id (e.g. BTC-USD); survives ticker WS race. */
  rsiByProductId: Record<string, number>;
  connected: boolean;
}

const initialState: CryptoPricesState = {
  tickers: {},
  rsiByProductId: {},
  connected: false,
};

const cryptoPricesSlice = createSlice({
  name: "cryptoPrices",
  initialState,
  reducers: {
    updateTicker(
      state,
      action: PayloadAction<{ productId: string; data: TickerData }>,
    ) {
      const { productId, data } = action.payload;
      const prev = state.tickers[productId];
      state.tickers[productId] = {
        ...data,
        rsi:
          data.rsi ??
          prev?.rsi ??
          state.rsiByProductId[productId],
      };
    },
    setTickerRsi(
      state,
      action: PayloadAction<{ productId: string; rsi: number }>,
    ) {
      const { productId, rsi } = action.payload;
      state.rsiByProductId[productId] = rsi;
      const prev = state.tickers[productId];
      if (prev) {
        state.tickers[productId] = { ...prev, rsi };
      }
    },
    setConnected(state, action: PayloadAction<boolean>) {
      state.connected = action.payload;
    },
  },
});

export const { updateTicker, setTickerRsi, setConnected } =
  cryptoPricesSlice.actions;
export default cryptoPricesSlice.reducer;

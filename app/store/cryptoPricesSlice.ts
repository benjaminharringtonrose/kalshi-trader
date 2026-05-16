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
  /** 5m spot % change from 1m closes (same feed as RSI). */
  momentum5mPct?: number;
}

interface CryptoPricesState {
  tickers: Record<string, TickerData>;
  /** RSI keyed by Coinbase product id (e.g. BTC-USD); survives ticker WS race. */
  rsiByProductId: Record<string, number>;
  /** 5m momentum % keyed by Coinbase product id. */
  momentum5mByProductId: Record<string, number>;
  /** ~30m spot closes (oldest → newest) for live price card sparklines. */
  sparklineByProductId: Record<string, number[]>;
  connected: boolean;
}

const initialState: CryptoPricesState = {
  tickers: {},
  rsiByProductId: {},
  momentum5mByProductId: {},
  sparklineByProductId: {},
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
        momentum5mPct:
          data.momentum5mPct ??
          prev?.momentum5mPct ??
          state.momentum5mByProductId[productId],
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
    setTickerMomentum5m(
      state,
      action: PayloadAction<{ productId: string; momentum5mPct: number }>,
    ) {
      const { productId, momentum5mPct } = action.payload;
      state.momentum5mByProductId[productId] = momentum5mPct;
      const prev = state.tickers[productId];
      if (prev) {
        state.tickers[productId] = { ...prev, momentum5mPct };
      }
    },
    setConnected(state, action: PayloadAction<boolean>) {
      state.connected = action.payload;
    },
    setSparkline(
      state,
      action: PayloadAction<{ productId: string; prices: number[] }>,
    ) {
      const { productId, prices } = action.payload;
      if (prices.length < 2) {
        delete state.sparklineByProductId[productId];
        return;
      }
      state.sparklineByProductId[productId] = prices;
    },
  },
});

export const {
  updateTicker,
  setTickerRsi,
  setTickerMomentum5m,
  setSparkline,
  setConnected,
} = cryptoPricesSlice.actions;
export default cryptoPricesSlice.reducer;

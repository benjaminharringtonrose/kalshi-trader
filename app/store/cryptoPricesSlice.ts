import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export interface TickerData {
  price: number;
  open24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  changePct: number;
  lastUpdated: number;
}

interface CryptoPricesState {
  tickers: Record<string, TickerData>;
  connected: boolean;
}

const initialState: CryptoPricesState = {
  tickers: {},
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
      state.tickers[action.payload.productId] = action.payload.data;
    },
    setConnected(state, action: PayloadAction<boolean>) {
      state.connected = action.payload;
    },
  },
});

export const { updateTicker, setConnected } = cryptoPricesSlice.actions;
export default cryptoPricesSlice.reducer;

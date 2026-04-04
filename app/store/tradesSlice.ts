import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { TradeRecord } from "../lib/types";

interface TradesSliceState {
  trades: TradeRecord[];
}

const initialState: TradesSliceState = {
  trades: [],
};

const tradesSlice = createSlice({
  name: "trades",
  initialState,
  reducers: {
    setTrades(state, action: PayloadAction<TradeRecord[]>) {
      state.trades = action.payload;
    },
  },
});

export const { setTrades } = tradesSlice.actions;
export default tradesSlice.reducer;

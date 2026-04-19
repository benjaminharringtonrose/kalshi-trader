import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { TradeRecord } from "../lib/types";

export const RECENT_TRADES_LISTENER_LIMIT = 200;

interface TradesSliceState {
  /** Last N trades by createdAt (realtime listener). Trade blotter uses this only. */
  recentTrades: TradeRecord[];
  /**
   * Full collection snapshot from `fetchAllTradesOnce` (charts / stats when loaded).
   * Not realtime; marked stale when `recentTrades` updates.
   */
  fullHistoryTrades: TradeRecord[] | null;
  fullHistoryStale: boolean;
}

const initialState: TradesSliceState = {
  recentTrades: [],
  fullHistoryTrades: null,
  fullHistoryStale: false,
};

const tradesSlice = createSlice({
  name: "trades",
  initialState,
  reducers: {
    setRecentTrades(state, action: PayloadAction<TradeRecord[]>) {
      state.recentTrades = action.payload;
      if (state.fullHistoryTrades !== null) {
        state.fullHistoryStale = true;
      }
    },
    setFullHistoryTrades(state, action: PayloadAction<TradeRecord[]>) {
      state.fullHistoryTrades = action.payload;
      state.fullHistoryStale = false;
    },
    clearFullHistoryTrades(state) {
      state.fullHistoryTrades = null;
      state.fullHistoryStale = false;
    },
  },
});

export const { setRecentTrades, setFullHistoryTrades, clearFullHistoryTrades } =
  tradesSlice.actions;
export default tradesSlice.reducer;

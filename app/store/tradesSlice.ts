import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { TradeRecord } from "../utils/types";

export const RECENT_TRADES_LISTENER_LIMIT = 200;

interface TradesSliceState {
  /** Last N trades by createdAt (realtime listener). Trade blotter uses this only. */
  recentTrades: TradeRecord[];
  /**
   * All open / partial / pending trades (realtime). Not subject to the recent-200 cap so
   * live price cards and OPEN blotter stay aligned after refresh.
   */
  liveTrades: TradeRecord[];
  /**
   * Set true after the first `trades` query snapshot (even if empty). Used to gate UI that
   * should not flash before Firestore has delivered the initial trade list.
   */
  recentTradesListenerHydrated: boolean;
  /** Set true after the first open-trades query snapshot. */
  liveTradesListenerHydrated: boolean;
  /**
   * Full collection snapshot from `fetchAllTradesOnce` (charts / stats when loaded).
   * Not realtime; marked stale when `recentTrades` updates.
   */
  fullHistoryTrades: TradeRecord[] | null;
  fullHistoryStale: boolean;
}

const initialState: TradesSliceState = {
  recentTrades: [],
  liveTrades: [],
  recentTradesListenerHydrated: false,
  liveTradesListenerHydrated: false,
  fullHistoryTrades: null,
  fullHistoryStale: false,
};

const tradesSlice = createSlice({
  name: "trades",
  initialState,
  reducers: {
    setRecentTrades(state, action: PayloadAction<TradeRecord[]>) {
      state.recentTrades = action.payload;
      state.recentTradesListenerHydrated = true;
      if (state.fullHistoryTrades !== null) {
        state.fullHistoryStale = true;
      }
    },
    setLiveTrades(state, action: PayloadAction<TradeRecord[]>) {
      state.liveTrades = action.payload;
      state.liveTradesListenerHydrated = true;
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

export const {
  setRecentTrades,
  setLiveTrades,
  setFullHistoryTrades,
  clearFullHistoryTrades,
} = tradesSlice.actions;
export default tradesSlice.reducer;

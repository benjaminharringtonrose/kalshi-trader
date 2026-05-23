import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export interface UiState {
  /** When false (default), external Kalshi import trades are excluded from stats/chart/analytics. */
  showExternalTrades: boolean;
}

const initialState: UiState = {
  showExternalTrades: false,
};

const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    setShowExternalTrades(state, action: PayloadAction<boolean>) {
      state.showExternalTrades = action.payload;
    },
  },
});

export const { setShowExternalTrades } = uiSlice.actions;
export default uiSlice.reducer;

import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Signal, ScannedMarket } from "../utils/types";

interface SignalsSliceState {
  signals: Signal[];
  scannedMarkets: ScannedMarket[];
}

const initialState: SignalsSliceState = {
  signals: [],
  scannedMarkets: [],
};

const signalsSlice = createSlice({
  name: "signals",
  initialState,
  reducers: {
    setSignalsAndScanned(
      state,
      action: PayloadAction<{
        signals: Signal[];
        scannedMarkets: ScannedMarket[];
      }>,
    ) {
      state.signals = action.payload.signals;
      state.scannedMarkets = action.payload.scannedMarkets;
    },
  },
});

export const { setSignalsAndScanned } = signalsSlice.actions;
export default signalsSlice.reducer;

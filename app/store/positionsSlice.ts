import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { OpenPosition } from "../utils/types";

interface PositionsSliceState {
  positions: OpenPosition[];
}

const initialState: PositionsSliceState = {
  positions: [],
};

const positionsSlice = createSlice({
  name: "positions",
  initialState,
  reducers: {
    setPositions(state, action: PayloadAction<OpenPosition[]>) {
      state.positions = action.payload;
    },
  },
});

export const { setPositions } = positionsSlice.actions;
export default positionsSlice.reducer;

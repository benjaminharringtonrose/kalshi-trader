import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Alert } from "../utils/types";

interface AlertsSliceState {
  alerts: Alert[];
}

const initialState: AlertsSliceState = {
  alerts: [],
};

const alertsSlice = createSlice({
  name: "alerts",
  initialState,
  reducers: {
    setAlerts(state, action: PayloadAction<Alert[]>) {
      state.alerts = action.payload.slice(0, 200);
    },
  },
});

export const { setAlerts } = alertsSlice.actions;
export default alertsSlice.reducer;

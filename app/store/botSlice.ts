import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { BotStatus, RiskStatus, RuntimeConfig } from "../lib/types";

interface BotSliceState {
  status: BotStatus | null;
  risk: RiskStatus | null;
  config: RuntimeConfig | null;
  connected: boolean;
  /** Last non-null Kalshi balance from `bot/risk`; redux-persist restores for cold start / offline. */
  persistedKalshiBalance: number | null;
}

const initialState: BotSliceState = {
  status: null,
  risk: null,
  config: null,
  connected: false,
  persistedKalshiBalance: null,
};

const botSlice = createSlice({
  name: "bot",
  initialState,
  reducers: {
    setStatus(state, action: PayloadAction<BotStatus>) {
      state.status = action.payload;
    },
    setRisk(state, action: PayloadAction<RiskStatus>) {
      state.risk = action.payload;
      if (action.payload.kalshiBalance != null) {
        state.persistedKalshiBalance = action.payload.kalshiBalance;
      }
    },
    setConfig(state, action: PayloadAction<RuntimeConfig>) {
      state.config = action.payload;
    },
    setConnected(state, action: PayloadAction<boolean>) {
      state.connected = action.payload;
    },
  },
});

export const { setStatus, setRisk, setConfig, setConnected } = botSlice.actions;
export default botSlice.reducer;

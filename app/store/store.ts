import { configureStore } from "@reduxjs/toolkit";
import botReducer from "./botSlice";
import tradesReducer from "./tradesSlice";
import positionsReducer from "./positionsSlice";
import signalsReducer from "./signalsSlice";
import alertsReducer from "./alertsSlice";
import cryptoPricesReducer from "./cryptoPricesSlice";
import { commandsApi } from "./commandsApi";

export const store = configureStore({
  reducer: {
    bot: botReducer,
    trades: tradesReducer,
    positions: positionsReducer,
    signals: signalsReducer,
    alerts: alertsReducer,
    cryptoPrices: cryptoPricesReducer,
    [commandsApi.reducerPath]: commandsApi.reducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware().concat(commandsApi.middleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

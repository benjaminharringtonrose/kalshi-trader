import { configureStore } from "@reduxjs/toolkit";
import {
  persistReducer,
  persistStore,
  FLUSH,
  REHYDRATE,
  PAUSE,
  PERSIST,
  PURGE,
  REGISTER,
} from "redux-persist";
import AsyncStorage from "@react-native-async-storage/async-storage";
import botReducer from "./botSlice";
import tradesReducer from "./tradesSlice";
import positionsReducer from "./positionsSlice";
import signalsReducer from "./signalsSlice";
import alertsReducer from "./alertsSlice";
import cryptoPricesReducer from "./cryptoPricesSlice";
import uiReducer from "./uiSlice";
import { commandsApi } from "./commandsApi";
import { useDispatch, useSelector } from "react-redux";

const uiPersistConfig = {
  key: "kalshi-trader:ui",
  storage: AsyncStorage,
  whitelist: ["showExternalTrades"],
};

const tradesPersistConfig = {
  key: "kalshi-trader:trades",
  storage: AsyncStorage,
  /** Only persist full-history snapshot from "Refresh full history" (charts / analysis). */
  whitelist: ["fullHistoryTrades"],
};

const botPersistConfig = {
  key: "kalshi-trader:bot",
  storage: AsyncStorage,
  whitelist: ["persistedKalshiBalance"],
};

const persistedTradesReducer = persistReducer(
  tradesPersistConfig,
  tradesReducer,
);
const persistedBotReducer = persistReducer(botPersistConfig, botReducer);
const persistedUiReducer = persistReducer(uiPersistConfig, uiReducer);

export const store = configureStore({
  reducer: {
    bot: persistedBotReducer,
    trades: persistedTradesReducer,
    positions: positionsReducer,
    signals: signalsReducer,
    alerts: alertsReducer,
    cryptoPrices: cryptoPricesReducer,
    ui: persistedUiReducer,
    [commandsApi.reducerPath]: commandsApi.reducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER],
      },
    }).concat(commandsApi.middleware),
});

export const persistor = persistStore(store);

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();

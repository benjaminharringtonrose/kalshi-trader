import React from "react";
import { Stack } from "expo-router";
import { Provider } from "react-redux";
import { PersistGate } from "redux-persist/integration/react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { store, persistor } from "../store/store";
import { StatusBar } from "expo-status-bar";
import { useFirestoreSync } from "../hooks/useFirestoreSync";
import { ToastProvider } from "../context/ToastContext";

function FirestoreSync() {
  useFirestoreSync();
  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <Provider store={store}>
        <PersistGate loading={null} persistor={persistor}>
          <ToastProvider>
            <FirestoreSync />
            <StatusBar style="light" />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: "#030712" },
              }}
            />
          </ToastProvider>
        </PersistGate>
      </Provider>
    </SafeAreaProvider>
  );
}

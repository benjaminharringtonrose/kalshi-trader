import React from "react";
import { Stack } from "expo-router";
import { Provider } from "react-redux";
import { PersistGate } from "redux-persist/integration/react";
import { store, persistor } from "../store/store";
import { StatusBar } from "expo-status-bar";
import { useFirestoreSync } from "../hooks/useFirestoreSync";

function FirestoreSync() {
  useFirestoreSync();
  return null;
}

export default function RootLayout() {
  return (
    <Provider store={store}>
      <PersistGate loading={null} persistor={persistor}>
        <FirestoreSync />
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: "#030712" },
          }}
        />
      </PersistGate>
    </Provider>
  );
}

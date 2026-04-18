import React from "react";
import { Stack } from "expo-router";
import { Provider } from "react-redux";
import { store } from "../store/store";
import { StatusBar } from "expo-status-bar";
import { useFirestoreSync } from "../hooks/useFirestoreSync";

function FirestoreSync() {
  useFirestoreSync();
  return null;
}

export default function RootLayout() {
  return (
    <Provider store={store}>
      <FirestoreSync />
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: "#030712" },
        }}
      />
    </Provider>
  );
}

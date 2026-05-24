import "react-native-gesture-handler";
import React from "react";
import { NavigationContainer } from "@react-navigation/native";
import { Provider } from "react-redux";
import { PersistGate } from "redux-persist/integration/react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { store, persistor } from "./store/store";
import { useFirestoreSync } from "./hooks/useFirestoreSync";
import { usePushNotifications } from "./hooks/usePushNotifications";
import { ToastProvider } from "./context/ToastContext";
import RootTabs from "./navigation/RootTabs";
import { appNavigationTheme } from "./navigation/navigationTheme";

function FirestoreSync() {
  useFirestoreSync();
  return null;
}

function PushNotificationsRegistration() {
  usePushNotifications();
  return null;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Provider store={store}>
        <PersistGate loading={null} persistor={persistor}>
          <ToastProvider>
            <FirestoreSync />
            <PushNotificationsRegistration />
            <StatusBar style="light" />
            <NavigationContainer theme={appNavigationTheme}>
              <RootTabs />
            </NavigationContainer>
          </ToastProvider>
        </PersistGate>
      </Provider>
    </SafeAreaProvider>
  );
}

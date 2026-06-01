import "react-native-gesture-handler";
import React, { useEffect } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { Provider } from "react-redux";
import { PersistGate } from "redux-persist/integration/react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppBottomSheetProvider } from "./components/BottomSheet/AppBottomSheetProvider";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { store, persistor } from "./store/store";
import { useFirestoreSync } from "./hooks/useFirestoreSync";
import { useCoinbaseTicker } from "./hooks/useCoinbaseTicker";
import { usePushNotifications } from "./hooks/usePushNotifications";
import { ToastProvider } from "./context/ToastContext";
import RootTabs from "./navigation/RootTabs";
import { appNavigationTheme } from "./navigation/navigationTheme";
import { setupWebChrome } from "./setupWebChrome";
import { theme } from "./utils/theme";

function FirestoreSync() {
  useFirestoreSync();
  return null;
}

function PushNotificationsRegistration() {
  usePushNotifications();
  return null;
}

function CoinbaseTickerSync() {
  useCoinbaseTicker();
  return null;
}

function AppChrome() {
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(theme.screen);
    if (Platform.OS === "web") {
      setupWebChrome();
    }
  }, []);

  return (
    <>
      <FirestoreSync />
      <CoinbaseTickerSync />
      <PushNotificationsRegistration />
      <StatusBar style="light" />
      <AppBottomSheetProvider>
        <NavigationContainer theme={appNavigationTheme}>
          <View style={styles.appRoot}>
            <RootTabs />
          </View>
        </NavigationContainer>
      </AppBottomSheetProvider>
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Provider store={store}>
        <PersistGate loading={null} persistor={persistor}>
          <ToastProvider>
            <AppChrome />
          </ToastProvider>
        </PersistGate>
      </Provider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
    backgroundColor: theme.screen,
  },
});

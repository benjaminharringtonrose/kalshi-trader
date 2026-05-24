import { Platform } from "react-native";
import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { theme } from "../utils/theme";
import { WebConstrainedStackHeader } from "./WebConstrainedStackHeader";

/** Shared native-stack header for tab root screens (large title on iOS). */
export const tabNativeStackScreenOptions: NativeStackNavigationOptions = {
  headerLargeTitleEnabled: Platform.OS === "ios",
  headerShadowVisible: false,
  ...(Platform.OS === "web" ? { header: WebConstrainedStackHeader } : {}),
  headerStyle: {
    backgroundColor: theme.screen,
  },
  headerLargeStyle: {
    backgroundColor: theme.screen,
  },
  headerTintColor: theme.textPrimary,
  headerTitleStyle: {
    fontFamily: "monospace",
    fontWeight: "700",
    color: theme.textPrimary,
  },
  headerLargeTitleStyle: {
    fontFamily: "monospace",
    fontWeight: "700",
    color: theme.textPrimary,
    fontSize: 20,
  },
  contentStyle: {
    backgroundColor: theme.screen,
  },
};

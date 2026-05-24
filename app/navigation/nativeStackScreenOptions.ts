import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { theme } from "../utils/theme";

/** Tab stacks use in-scroll Reanimated large titles; hide native header everywhere. */
export const tabNativeStackScreenOptions: NativeStackNavigationOptions = {
  headerShown: false,
  contentStyle: {
    backgroundColor: theme.screen,
  },
  statusBarStyle: "light",
};

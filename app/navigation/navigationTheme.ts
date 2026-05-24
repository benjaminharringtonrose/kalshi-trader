import {
  DarkTheme,
  type Theme,
} from "@react-navigation/native";
import { theme } from "../utils/theme";

/** Dark nav theme so native / web headers use light text on black chrome. */
export const appNavigationTheme: Theme = {
  ...DarkTheme,
  dark: true,
  colors: {
    ...DarkTheme.colors,
    primary: theme.accent,
    background: theme.screen,
    card: theme.screen,
    text: theme.textPrimary,
    border: theme.border,
    notification: theme.accent,
  },
};

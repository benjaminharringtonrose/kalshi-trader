import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";

/** Shared CryptoPrices tile chrome — matches dashboard hairline borders. */
export const priceTileChrome = StyleSheet.create({
  surface: {
    backgroundColor: theme.card,
    padding: 8,
    borderRadius: theme.radiusCard,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.borderDivider,
  },
  surfaceActive: {
    backgroundColor: theme.cardActive,
    borderColor: theme.accentBorderStrong,
    borderLeftWidth: 2,
    borderLeftColor: theme.accent,
  },
});

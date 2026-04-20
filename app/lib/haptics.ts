import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/** Light tap — use for buttons and tappable rows (no-op on web). */
export function hapticLight(): void {
  if (Platform.OS === "web") return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** Selection change — suited for tabs, toggles, pickers (no-op on web). */
export function hapticSelection(): void {
  if (Platform.OS === "web") return;
  void Haptics.selectionAsync().catch(() => {});
}

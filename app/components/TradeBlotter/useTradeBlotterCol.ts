import { useWindowDimensions } from "react-native";
import { BLOTTER_MOBILE_LAYOUT_MAX_WIDTH } from "./constants";
import { tradeBlotterColLayout, type TradeBlotterColKey } from "./utils";

/** Column flex/minWidth with mobile tweaks (e.g. narrower Closes). */
export function useTradeBlotterCol() {
  const { width } = useWindowDimensions();
  const mobile = width < BLOTTER_MOBILE_LAYOUT_MAX_WIDTH;
  return (key: TradeBlotterColKey) =>
    tradeBlotterColLayout(key, { mobile });
}

import { useMemo } from "react";
import { useSelector } from "react-redux";
import { selectShowExternalTrades } from "../store/selectors";
import { filterTradesForAnalytics } from "../utils/tradeFilters";
import type { TradeRecord } from "../utils/types";

export function useAnalyticsFilteredTrades(trades: TradeRecord[]): TradeRecord[] {
  const showExternalTrades = useSelector(selectShowExternalTrades);
  return useMemo(
    () => filterTradesForAnalytics(trades, showExternalTrades),
    [trades, showExternalTrades],
  );
}

import { useMemo } from "react";
import { useSelector } from "react-redux";
import {
  selectBotConfig,
  selectBotStatus,
  selectShowExternalTrades,
} from "../store/selectors";
import {
  filterTradesForPaperMode,
  isPaperTradingEffective,
} from "../utils/paperTrading";
import { filterTradesForAnalytics } from "../utils/tradeFilters";
import type { TradeRecord } from "../utils/types";

/** External imports (toggle) + paper/live mode for stats, chart, blotter, analytics. */
export function useAnalyticsFilteredTrades(trades: TradeRecord[]): TradeRecord[] {
  const showExternalTrades = useSelector(selectShowExternalTrades);
  const status = useSelector(selectBotStatus);
  const cfg = useSelector(selectBotConfig);
  const isPaper = isPaperTradingEffective(status, cfg);
  return useMemo(() => {
    const withoutExternal = filterTradesForAnalytics(trades, showExternalTrades);
    return filterTradesForPaperMode(withoutExternal, isPaper);
  }, [trades, showExternalTrades, isPaper]);
}

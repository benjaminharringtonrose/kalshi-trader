import { useMemo } from "react";
import { useAppSelector } from "../store/store";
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
  const showExternalTrades = useAppSelector(selectShowExternalTrades);
  const status = useAppSelector(selectBotStatus);
  const cfg = useAppSelector(selectBotConfig);
  const isPaper = isPaperTradingEffective(status, cfg);
  return useMemo(() => {
    const withoutExternal = filterTradesForAnalytics(trades, showExternalTrades);
    return filterTradesForPaperMode(withoutExternal, isPaper);
  }, [trades, showExternalTrades, isPaper]);
}

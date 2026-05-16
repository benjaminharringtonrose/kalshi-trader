import { useMemo } from "react";
import { buildAllTimePnlSeries } from "../components/PnlChart/utils";
import type { TradeRecord } from "../utils/types";

/**
 * Memoized all-time cumulative settled P&L series for the dashboard P&L chart (ALL range).
 */
export function useAllTimePnlSeries(
  trades: TradeRecord[],
  isPaper: boolean,
): ReturnType<typeof buildAllTimePnlSeries> {
  return useMemo(
    () => buildAllTimePnlSeries(trades, isPaper),
    [trades, isPaper],
  );
}

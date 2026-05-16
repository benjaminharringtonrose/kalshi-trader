import { useMemo } from "react";
import {
  buildCliPrintModel,
  type TradeRecord as CliTradeRecord,
} from "@kalshi/cli-trade-analysis";
import { firebaseConfig } from "../utils/firebase";
import type { TradeRecord } from "../utils/types";

/**
 * Memoized CLI trade-analysis model for in-app analytics (same shape as `cli-print` output).
 */
export function useCliPrintModel(trades: TradeRecord[]) {
  return useMemo(
    () =>
      buildCliPrintModel(trades as CliTradeRecord[], {
        projectId: firebaseConfig.projectId,
        outputPath: "(app)",
      }),
    [trades],
  );
}

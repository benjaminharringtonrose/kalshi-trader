import type { TradeRecord } from "../types";

/** Kalshi portfolio import rows — excluded from GRU training and inference sequences. */
export function isExternalTrade(trade: TradeRecord): boolean {
  return trade.external === true;
}

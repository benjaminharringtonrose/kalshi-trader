import { useMemo } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import { parseStrike } from "../../utils/cryptoPrices";
import { isOpenSectionTrade } from "../../TradeBlotter/utils";
import { referenceStrikeForDistance } from "../utils";

export interface LivePriceProductRow {
  id: string;
  symbol: string;
}

/**
 * Per-visible-product strike used for “% from strike” and whether the card is ACTIVE
 * (open blotter trade or non-zero position for that Kalshi prefix).
 */
export const useCryptoPriceStrikeAndActive = (
  visibleProducts: readonly LivePriceProductRow[],
) => {
  const trades = useSelector((s: RootState) => s.trades.recentTrades);
  const positions = useSelector((s: RootState) => s.positions.positions);
  const scannedMarkets = useSelector(
    (s: RootState) => s.signals.scannedMarkets,
  );
  const signals = useSelector((s: RootState) => s.signals.signals);

  return useMemo(() => {
    const distanceStrikes: Record<string, number> = {};
    const active: Record<string, boolean> = {};
    /** Match blotter OPEN: filled live legs only — not `pending` (orders not yet live). */
    const openTrades = trades
      .filter(isOpenSectionTrade)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    for (const p of visibleProducts) {
      const prefix = `KX${p.symbol}`;
      const hasOpenTrade = openTrades.some((t) => t.ticker.startsWith(prefix));
      const hasPosition = positions.some(
        (pos) =>
          pos.ticker.startsWith(prefix) &&
          (pos.yesContracts > 0 || pos.noContracts > 0),
      );
      active[p.symbol] = hasOpenTrade || hasPosition;
      const trade = openTrades.find((t) => t.ticker.startsWith(prefix));
      let tradeStrike: number | null = null;
      if (trade) {
        const s = parseStrike(trade.title);
        if (s !== null) {
          tradeStrike = s;
        }
      }
      const ref =
        tradeStrike === null
          ? referenceStrikeForDistance(prefix, scannedMarkets, signals, trades)
          : null;
      const dist = tradeStrike ?? ref;
      if (dist !== null) distanceStrikes[p.symbol] = dist;
    }
    return {
      distanceStrikeBySymbol: distanceStrikes,
      activeBySymbol: active,
    };
  }, [trades, positions, scannedMarkets, signals, visibleProducts]);
};

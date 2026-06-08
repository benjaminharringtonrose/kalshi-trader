import { useEffect, useMemo, useState } from "react";
import { useAppSelector } from "../../store/store";
import {
  selectBotConfig,
  selectRecentTrades,
  selectScannedMarkets,
  selectSignals,
} from "../../store/selectors";
import type { ScannedMarket } from "../../utils/types";
import {
  formatMinutesToClose,
  isMarketSettled,
  pickLatestSignalForPrefix,
  pickPrimaryScannedMarket,
  resolveStrikeForAsset,
  type PreviewSide,
} from "./assetMarketLiveUtils";

const LIVE_TICK_MS = 15_000;

export function useAssetMarketLive(
  kalshiPrefix: string,
  liveSpot: number | null,
) {
  const signals = useAppSelector(selectSignals);
  const scanned = useAppSelector(selectScannedMarkets);
  const trades = useAppSelector(selectRecentTrades);
  const cfg = useAppSelector(selectBotConfig);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), LIVE_TICK_MS);
    return () => clearInterval(id);
  }, []);

  return useMemo(() => {
    const prefixSignals = signals.filter((s) =>
      s.ticker.startsWith(kalshiPrefix),
    );
    const prefixMarkets = scanned.filter((m) =>
      m.ticker.startsWith(kalshiPrefix),
    );
    const activeSignal = pickLatestSignalForPrefix(signals, kalshiPrefix);
    let primaryMarket: ScannedMarket | null = null;
    if (activeSignal) {
      primaryMarket =
        prefixMarkets.find((m) => m.ticker === activeSignal.ticker) ??
        pickPrimaryScannedMarket(prefixMarkets);
    } else {
      primaryMarket = pickPrimaryScannedMarket(prefixMarkets);
    }

    const strike = resolveStrikeForAsset({
      kalshiPrefix,
      activeSignal,
      primaryMarket,
      scanned,
      signals,
      trades,
    });

    const distPct =
      strike !== null && liveSpot != null && liveSpot > 0
        ? ((liveSpot - strike) / strike) * 100
        : null;

    const closeTs = primaryMarket?.closeTs ?? null;
    const minutesToClose =
      closeTs != null
        ? Math.max(0, (closeTs * 1000 - nowMs) / 60_000)
        : null;
    const settled =
      closeTs != null ? isMarketSettled(closeTs, nowMs) : false;

    const defaultSide: PreviewSide =
      activeSignal?.side === "no"
        ? "no"
        : activeSignal?.side === "yes"
          ? "yes"
          : "yes";

    const minContracts = Math.max(1, cfg?.maxPositionSize ?? 1);

    return {
      nowMs,
      activeSignal,
      primaryMarket,
      prefixMarketCount: prefixMarkets.length,
      strike,
      distPct,
      closeTs,
      minutesToClose,
      minutesToCloseLabel:
        minutesToClose != null
          ? formatMinutesToClose(minutesToClose)
          : null,
      settled,
      defaultSide,
      minContracts,
      hasLiveContext: primaryMarket != null || activeSignal != null,
    };
  }, [
    signals,
    scanned,
    trades,
    kalshiPrefix,
    liveSpot,
    nowMs,
    cfg?.maxPositionSize,
  ]);
}

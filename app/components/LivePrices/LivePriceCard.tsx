import React, { memo, useCallback, type FC } from "react";
import {
  selectCryptoMomentumByProductId,
  selectCryptoRsiByProductId,
  selectCryptoSparklineByProductId,
  selectCryptoTickerByProductId,
} from "../../store/cryptoPriceSelectors";
import { useAppSelector } from "../../store/store";
import PriceCard from "./PriceCard";
import type { PriceCardAiEntryLabel } from "./aiEntryLabel";

export type LivePriceCardProps = {
  productId: string;
  symbol: string;
  distanceStrike: number | null;
  isActive: boolean;
  aiEntryLabel: PriceCardAiEntryLabel | null;
  onPress: (productId: string, symbol: string) => void;
};

/** Subscribes only to Redux fields for a single Coinbase product. */
const LivePriceCard: FC<LivePriceCardProps> = ({
  productId,
  symbol,
  distanceStrike,
  isActive,
  aiEntryLabel,
  onPress,
}) => {
  const ticker = useAppSelector((state) =>
    selectCryptoTickerByProductId(state, productId),
  );

  const rsi = useAppSelector((state) =>
    selectCryptoRsiByProductId(state, productId),
  );

  const momentum5mPct = useAppSelector((state) =>
    selectCryptoMomentumByProductId(state, productId),
  );

  const sparklinePrices = useAppSelector((state) =>
    selectCryptoSparklineByProductId(state, productId),
  );

  const handlePress = useCallback(
    () => onPress(productId, symbol),
    [onPress, productId, symbol],
  );

  return (
    <PriceCard
      symbol={symbol}
      ticker={ticker}
      sparklinePrices={sparklinePrices}
      rsi={rsi}
      momentum5mPct={momentum5mPct}
      distanceStrike={distanceStrike}
      isActive={isActive}
      aiEntryLabel={aiEntryLabel}
      onPress={handlePress}
    />
  );
};

export default memo(LivePriceCard);

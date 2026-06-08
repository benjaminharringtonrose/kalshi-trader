import React, { memo, type FC } from "react";
import { useSelector } from "react-redux";
import {
  selectCryptoMomentumByProductId,
  selectCryptoRsiByProductId,
  selectCryptoSparklineByProductId,
  selectCryptoTickerByProductId,
} from "../../store/cryptoPriceSelectors";
import PriceCard from "./PriceCard";
import type { PriceCardAiEntryLabel } from "./aiEntryLabel";

export type LivePriceCardProps = {
  productId: string;
  symbol: string;
  distanceStrike: number | null;
  isActive: boolean;
  aiEntryLabel: PriceCardAiEntryLabel | null;
  onPress: () => void;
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
  const ticker = useSelector(selectCryptoTickerByProductId(productId));
  const rsi = useSelector(selectCryptoRsiByProductId(productId));
  const momentum5mPct = useSelector(selectCryptoMomentumByProductId(productId));
  const sparklinePrices = useSelector(
    selectCryptoSparklineByProductId(productId),
  );

  return (
    <PriceCard
      symbol={symbol}
      ticker={ticker}
      sparklinePrices={sparklinePrices ?? []}
      rsi={rsi}
      momentum5mPct={momentum5mPct}
      distanceStrike={distanceStrike}
      isActive={isActive}
      aiEntryLabel={aiEntryLabel}
      onPress={onPress}
    />
  );
};

export default memo(LivePriceCard);

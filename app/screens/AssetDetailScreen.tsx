import React, { useMemo } from "react";
import { View } from "react-native";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import TabScreenScroll from "../components/TabScreenScroll/TabScreenScroll";
import AssetDetailHero from "../components/AssetDetail/AssetDetailHero";
import AssetDetailLiveSection from "../components/AssetDetail/AssetDetailLiveSection";
import AssetAiCheckIn from "../components/AssetDetail/AssetAiCheckIn";
import AssetPriceChart from "../components/AssetDetail/AssetPriceChart";
import AssetOpenActivity from "../components/AssetDetail/AssetOpenActivity";
import { useAssetMarketLive } from "../components/AssetDetail/useAssetMarketLive";
import { useCryptoPriceStrikeAndActive } from "../components/LivePrices/hooks/useCryptoPriceStrikeAndActive";
import {
  selectCryptoMomentumByProductId,
  selectCryptoPricesConnected,
  selectCryptoRsiByProductId,
  selectCryptoSparklineByProductId,
  selectCryptoTickerByProductId,
} from "../store/cryptoPriceSelectors";
import type { DashboardStackParamList } from "../navigation/TabStacks";
import { assetDetailStyles } from "../components/AssetDetail/assetDetailStyles";
import { useAppSelector } from "@/store/store";

export default function AssetDetailScreen() {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<DashboardStackParamList, "AssetDetail">>();
  const { coinbaseProductId, symbol, kalshiPrefix, label } = route.params;

  const product = useMemo(
    () => ({ id: coinbaseProductId, symbol }),
    [coinbaseProductId, symbol],
  );

  const ticker = useAppSelector((state) =>
    selectCryptoTickerByProductId(state, coinbaseProductId),
  );

  const liveRsi = useAppSelector((state) =>
    selectCryptoRsiByProductId(state, coinbaseProductId),
  );
  const liveMom = useAppSelector((state) =>
    selectCryptoMomentumByProductId(state, coinbaseProductId),
  );
  const sparklinePrices = useAppSelector((state) =>
    selectCryptoSparklineByProductId(state, coinbaseProductId),
  );
  const connected = useAppSelector(selectCryptoPricesConnected);

  const { activeBySymbol, aiEntryLabelBySymbol } =
    useCryptoPriceStrikeAndActive([product]);

  const livePrice = ticker?.price ?? null;

  const liveMarket = useAssetMarketLive(kalshiPrefix, livePrice);

  return (
    <TabScreenScroll title={symbol} onBackPress={() => navigation.goBack()}>
      <AssetDetailHero
        symbol={symbol}
        label={label}
        ticker={ticker}
        sparklinePrices={sparklinePrices ?? []}
        isActive={activeBySymbol[symbol] ?? false}
        aiEntryLabel={aiEntryLabelBySymbol[symbol] ?? null}
        connected={connected}
      />
      <View style={assetDetailStyles.sectionGap} />
      <AssetPriceChart
        productId={coinbaseProductId}
        symbol={symbol}
        livePrice={livePrice}
      />
      <View style={assetDetailStyles.sectionGap} />
      <AssetDetailLiveSection
        symbol={symbol}
        liveSpot={livePrice}
        rsi={liveRsi}
        momentum5mPct={liveMom}
        live={liveMarket}
      />
      <View style={assetDetailStyles.sectionGap} />
      <AssetAiCheckIn
        symbol={symbol}
        rsi={liveRsi}
        momentum5mPct={liveMom}
        live={liveMarket}
      />
      <View style={assetDetailStyles.sectionGap} />
      <AssetOpenActivity kalshiPrefix={kalshiPrefix} symbol={symbol} />
    </TabScreenScroll>
  );
}

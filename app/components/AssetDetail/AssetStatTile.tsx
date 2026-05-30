import React, { memo, type FC } from "react";
import { View, Text, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { assetDetailStyles } from "./assetDetailStyles";

export type AssetStatTileProps = {
  label: string;
  value: string;
  valueStyle?: StyleProp<TextStyle>;
  wide?: boolean;
  style?: StyleProp<ViewStyle>;
};

const AssetStatTile: FC<AssetStatTileProps> = ({
  label,
  value,
  valueStyle,
  wide,
  style,
}) => (
  <View
    style={[
      assetDetailStyles.statTile,
      wide && assetDetailStyles.statTileWide,
      style,
    ]}
  >
    <Text style={assetDetailStyles.statLabel}>{label}</Text>
    <Text
      style={[assetDetailStyles.statValue, valueStyle]}
      numberOfLines={2}
    >
      {value}
    </Text>
  </View>
);

export default memo(AssetStatTile);

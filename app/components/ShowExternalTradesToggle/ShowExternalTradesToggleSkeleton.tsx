import React, { memo, type FC } from "react";
import { StyleSheet, View } from "react-native";
import Skeleton from "../Skeleton/Skeleton";
import { styles as panelStyles } from "./styles";

const skel = StyleSheet.create({
  label: {
    flex: 1,
    maxWidth: 220,
    height: 11,
    borderRadius: 3,
  },
  toggle: {
    width: 34,
    height: 18,
    borderRadius: 9,
  },
});

const ShowExternalTradesToggleSkeleton: FC = () => (
  <View style={panelStyles.row}>
    <Skeleton borderRadius={3} style={skel.label} />
    <Skeleton borderRadius={9} style={skel.toggle} />
  </View>
);

export default memo(ShowExternalTradesToggleSkeleton);

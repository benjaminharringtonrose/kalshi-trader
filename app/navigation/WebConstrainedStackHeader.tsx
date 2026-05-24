import React from "react";
import { StyleSheet, View } from "react-native";
import { Header, getHeaderTitle } from "@react-navigation/elements";
import type { NativeStackHeaderProps } from "@react-navigation/native-stack";
import {
  TAB_SCREEN_CONTENT_MAX_WIDTH,
  TAB_SCREEN_HORIZONTAL_PADDING,
} from "../constants/tabScreenLayout";
import { theme } from "../utils/theme";

/** Web native-stack header aligned to the same max width as tab scroll content. */
export function WebConstrainedStackHeader({
  back,
  options,
  route,
}: NativeStackHeaderProps) {
  const title = getHeaderTitle(options, route.name);
  const {
    header: _header,
    headerShown: _headerShown,
    headerBackIcon: _headerBackIcon,
    headerBackImageSource: _headerBackImageSource,
    headerLeft,
    headerTransparent,
    headerBackTitle: _headerBackTitle,
    presentation: _presentation,
    contentStyle: _contentStyle,
    ...rest
  } = options;

  return (
    <View style={styles.outer}>
      <View style={styles.inner}>
        <Header
          {...rest}
          back={back}
          title={title}
          headerLeft={headerLeft}
          headerTransparent={headerTransparent}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    width: "100%",
    backgroundColor: theme.screen,
    alignItems: "center",
  },
  inner: {
    width: "100%",
    maxWidth: TAB_SCREEN_CONTENT_MAX_WIDTH,
    paddingHorizontal: TAB_SCREEN_HORIZONTAL_PADDING,
  },
});

import React, { memo, useContext, useEffect, useState, type FC } from "react";
import { Keyboard, Platform, StyleSheet, View } from "react-native";
import {
  BottomTabBarHeightCallbackContext,
  type BottomTabBarProps,
} from "@react-navigation/bottom-tabs";
import { useLinkBuilder } from "@react-navigation/native";
import AnimatedTabBarButton from "../AnimatedTabBarButton/AnimatedTabBarButton";
import TabBarBlurBackground from "../TabBarBlurBackground/TabBarBlurBackground";
import {
  TAB_SCREEN_CONTENT_MAX_WIDTH,
  TAB_SCREEN_HORIZONTAL_PADDING,
} from "../../constants/tabScreenLayout";
import {
  TAB_BAR_BOTTOM_OFFSET,
  TAB_BAR_ITEM_MIN_HEIGHT,
  TAB_BAR_PILL_MIN_HEIGHT,
  TAB_BAR_PILL_PADDING_HORIZONTAL,
  TAB_BAR_PILL_PADDING_VERTICAL,
} from "./constants";
import { theme } from "../../utils/theme";

function useIsKeyboardShown() {
  const [isKeyboardShown, setIsKeyboardShown] = useState(false);

  useEffect(() => {
    const handleKeyboardShow = () => setIsKeyboardShown(true);
    const handleKeyboardHide = () => setIsKeyboardShown(false);

    const subscriptions =
      Platform.OS === "ios"
        ? [
            Keyboard.addListener("keyboardWillShow", handleKeyboardShow),
            Keyboard.addListener("keyboardWillHide", handleKeyboardHide),
          ]
        : [
            Keyboard.addListener("keyboardDidShow", handleKeyboardShow),
            Keyboard.addListener("keyboardDidHide", handleKeyboardHide),
          ];

    return () => {
      subscriptions.forEach((subscription) => subscription.remove());
    };
  }, []);

  return isKeyboardShown;
}

/**
 * Floating bottom tab bar — mobile-first layout, max-width column matches tab screens.
 */
const AppTabBar: FC<BottomTabBarProps> = ({
  state,
  descriptors,
  navigation,
  insets,
}) => {
  const { buildHref } = useLinkBuilder();
  const onHeightChange = useContext(BottomTabBarHeightCallbackContext);
  const isKeyboardShown = useIsKeyboardShown();

  const focusedRoute = state.routes[state.index];
  const focusedOptions = descriptors[focusedRoute.key].options;
  const hideOnKeyboard = focusedOptions.tabBarHideOnKeyboard ?? true;
  const isHidden = hideOnKeyboard && isKeyboardShown;

  const activeTintColor = focusedOptions.tabBarActiveTintColor ?? theme.accent;
  const inactiveTintColor =
    focusedOptions.tabBarInactiveTintColor ?? theme.tabBarInactive;

  useEffect(() => {
    if (isHidden) {
      onHeightChange?.(0);
    }
  }, [isHidden, onHeightChange]);

  if (isHidden) {
    return null;
  }

  const bottomInset = Platform.OS === "web" ? 8 : 4;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.shell,
        { paddingBottom: bottomInset + TAB_BAR_BOTTOM_OFFSET },
      ]}
      onLayout={(event) => {
        onHeightChange?.(event.nativeEvent.layout.height);
      }}
    >
      <View style={styles.column}>
        <View style={styles.pill}>
          <TabBarBlurBackground fillContainer />
          <View accessibilityRole="tablist" style={styles.items}>
            {state.routes.map((route, index) => {
              const { options } = descriptors[route.key];
              const focused = state.index === index;
              const color = focused ? activeTintColor : inactiveTintColor;

              const onPress = () => {
                const event = navigation.emit({
                  type: "tabPress",
                  target: route.key,
                  canPreventDefault: true,
                });

                if (!focused && !event.defaultPrevented) {
                  navigation.navigate(route.name, route.params);
                }
              };

              const onLongPress = () => {
                navigation.emit({
                  type: "tabLongPress",
                  target: route.key,
                });
              };

              const accessibilityLabel =
                options.tabBarAccessibilityLabel ?? options.title;

              return (
                <AnimatedTabBarButton
                  key={route.key}
                  href={buildHref(route.name, route.params)}
                  accessibilityRole="tab"
                  accessibilityState={focused ? { selected: true } : {}}
                  accessibilityLabel={accessibilityLabel}
                  testID={options.tabBarButtonTestID}
                  onPress={onPress}
                  onLongPress={onLongPress}
                  style={styles.item}
                >
                  {options.tabBarIcon?.({
                    focused,
                    color,
                    size: 23,
                  })}
                </AnimatedTabBarButton>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
};

export default memo(AppTabBar);

const styles = StyleSheet.create({
  shell: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    paddingHorizontal: TAB_SCREEN_HORIZONTAL_PADDING,
  },
  column: {
    width: "100%",
    maxWidth: TAB_SCREEN_CONTENT_MAX_WIDTH,
  },
  pill: {
    minHeight: TAB_BAR_PILL_MIN_HEIGHT,
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: theme.transparent,
    shadowColor: theme.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.4,
    shadowRadius: 18,
    elevation: 24,
  },
  items: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: TAB_BAR_PILL_PADDING_VERTICAL,
    paddingHorizontal: TAB_BAR_PILL_PADDING_HORIZONTAL,
  },
  item: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: TAB_BAR_ITEM_MIN_HEIGHT,
  },
});

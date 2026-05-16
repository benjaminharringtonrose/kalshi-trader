import React, { memo, useRef, type FC } from "react";
import {
  Animated,
  View,
  Text,
  Platform,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useScrollToTop } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { theme } from "../../utils/theme";
import {
  STICKY_HEADER_SCROLL_RANGE,
  TAB_SCREEN_CONTENT_TOP_EXTRA,
} from "./constants";
import { styles, tabScreenLargeHeaderStyle } from "./styles";

export { tabScreenLargeHeaderStyle };

export type TabScreenWithStickyHeaderProps = {
  stickyTitle: string;
  children: React.ReactNode;
  /** Appended to base `contentContainerStyle` (e.g. `{ flexGrow: 1 }`). */
  contentContainerStyle?: StyleProp<ViewStyle>;
};

/**
 * Scroll + safe-area top padding + condensed sticky header (slide + opacity on scroll).
 * Shared by Dashboard, Controls, and Analysis tabs.
 */
const TabScreenWithStickyHeader: FC<TabScreenWithStickyHeaderProps> = ({
  stickyTitle,
  children,
  contentContainerStyle,
}) => {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const scrollRef =
    useRef<React.ComponentRef<typeof Animated.ScrollView>>(null);
  const scrollY = useRef(new Animated.Value(0)).current;

  useScrollToTop(scrollRef);

  const stickyOpacity = scrollY.interpolate({
    inputRange: [
      0,
      STICKY_HEADER_SCROLL_RANGE * 0.35,
      STICKY_HEADER_SCROLL_RANGE,
    ],
    outputRange: [0, 0.35, 1],
    extrapolate: "clamp",
  });

  const stickyTranslateY = scrollY.interpolate({
    inputRange: [0, STICKY_HEADER_SCROLL_RANGE],
    outputRange: [-14, 0],
    extrapolate: "clamp",
  });

  const contentTopPad = insets.top + TAB_SCREEN_CONTENT_TOP_EXTRA;

  return (
    <View style={styles.root}>
      <Animated.ScrollView
        ref={scrollRef}
        style={styles.scroll}
        scrollEventThrottle={16}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: false },
        )}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: contentTopPad,
            paddingBottom: tabBarHeight + 28,
          },
          contentContainerStyle,
        ]}
      >
        {children}
      </Animated.ScrollView>

      <Animated.View
        pointerEvents="none"
        style={[
          styles.stickyHeaderOuter,
          {
            opacity: stickyOpacity,
            transform: [{ translateY: stickyTranslateY }],
          },
        ]}
      >
        <View
          style={[
            styles.stickyHeaderScrimRow,
            { paddingTop: insets.top + TAB_SCREEN_CONTENT_TOP_EXTRA },
          ]}
        >
          <View
            style={[
              styles.stickyHeaderInner,
              Platform.OS === "web" && styles.stickyHeaderInnerWeb,
            ]}
          >
            <Text style={styles.stickyTitle}>{stickyTitle}</Text>
          </View>
          <LinearGradient
            pointerEvents="none"
            colors={[
              theme.stickyScrim,
              theme.stickyFadeMid,
              theme.stickyFadeEnd,
            ]}
            locations={[0, 0.42, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={styles.stickyHeaderBottomFade}
          />
        </View>
      </Animated.View>
    </View>
  );
};

export default memo(TabScreenWithStickyHeader);

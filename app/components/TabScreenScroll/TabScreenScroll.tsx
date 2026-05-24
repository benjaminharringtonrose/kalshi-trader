import React, { memo, useRef, type FC } from "react";
import {
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useScrollToTop } from "@react-navigation/native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import MaskedView from "@react-native-masked-view/masked-view";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type AnimatedStyle,
} from "react-native-reanimated";
import {
  TAB_SCREEN_COMPACT_HEADER_ANIMATION_MS,
  TAB_SCREEN_COMPACT_HEADER_SCROLL_HYSTERESIS,
  TAB_SCREEN_COMPACT_HEADER_SCROLL_THRESHOLD,
  TAB_SCREEN_COMPACT_TITLE_FONT_SIZE,
  TAB_SCREEN_COMPACT_TITLE_FADE_IN_DELAY_MS,
  TAB_SCREEN_CONTENT_MAX_WIDTH,
  TAB_SCREEN_CONTENT_TOP_EXTRA,
  TAB_SCREEN_HORIZONTAL_PADDING,
  TAB_SCREEN_HEADER_EDGE_MASK_HEIGHT,
  TAB_SCREEN_LARGE_TITLE_BOTTOM_GAP,
  TAB_SCREEN_LARGE_TITLE_FONT_SIZE,
  TAB_SCREEN_STICKY_BAR_HEIGHT,
  TAB_SCREEN_STICKY_BAR_HEIGHT_NATIVE,
  TAB_SCREEN_STICKY_BAR_PADDING_BOTTOM_NATIVE,
  TAB_SCREEN_STICKY_BLUR_INTENSITY_IOS,
} from "../../constants/tabScreenLayout";
import { theme } from "../../utils/theme";

export type TabScreenScrollProps = {
  /** Large title shown at top; collapses to compact sticky header on scroll. */
  title: string;
  children: React.ReactNode;
  /** Appended to base `contentContainerStyle` (e.g. `{ flexGrow: 1 }`). */
  contentContainerStyle?: StyleProp<ViewStyle>;
};

const isWeb = Platform.OS === "web";
const collapseThreshold = TAB_SCREEN_COMPACT_HEADER_SCROLL_THRESHOLD;
const collapseHysteresis = TAB_SCREEN_COMPACT_HEADER_SCROLL_HYSTERESIS;
const collapseExpandBelow = collapseThreshold - collapseHysteresis;
const collapseAnimation = {
  duration: TAB_SCREEN_COMPACT_HEADER_ANIMATION_MS,
  easing: Easing.out(Easing.cubic),
};

type StickyHeaderChromeProps = {
  chromeHeight: number;
  barHeight: number;
  revealStyle: AnimatedStyle<ViewStyle>;
};

/** Translucent header fill with bottom edge masked to transparent. */
const StickyHeaderChrome: FC<StickyHeaderChromeProps> = ({
  chromeHeight,
  barHeight,
  revealStyle,
}) => {
  const maskSolidStop = Math.min(
    0.9,
    Math.max(0.55, (barHeight - 1) / chromeHeight),
  );
  const maskLocations = [0, maskSolidStop, 1] as const;
  const scrim = theme.stickyScrim;

  if (isWeb) {
    return (
      <Animated.View
        pointerEvents="none"
        style={[styles.stickyChrome, revealStyle]}
      >
        <LinearGradient
          pointerEvents="none"
          colors={[scrim, scrim, "rgba(0, 0, 0, 0)"]}
          locations={[...maskLocations]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    );
  }

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.stickyChrome, revealStyle]}
    >
      <MaskedView
        style={StyleSheet.absoluteFill}
        maskElement={
          <LinearGradient
            colors={["#000000", "#000000", "transparent"]}
            locations={[...maskLocations]}
            style={StyleSheet.absoluteFill}
          />
        }
      >
        <View style={StyleSheet.absoluteFill}>
          {Platform.OS === "ios" ? (
            <BlurView
              intensity={TAB_SCREEN_STICKY_BLUR_INTENSITY_IOS}
              tint="dark"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View
            style={[
              StyleSheet.absoluteFill,
              Platform.OS === "ios"
                ? styles.stickyChromeFillIos
                : styles.stickyChromeFill,
            ]}
          />
        </View>
      </MaskedView>
    </Animated.View>
  );
};

/**
 * Tab scroll container with iOS-style large title collapse (Reanimated).
 * Native stack header should be hidden (`headerShown: false`).
 */
const TabScreenScroll: FC<TabScreenScrollProps> = ({
  title,
  children,
  contentContainerStyle,
}) => {
  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const scrollRef =
    useRef<React.ComponentRef<typeof Animated.ScrollView>>(null);
  /** 0 = large title, 1 = compact sticky header (animated on threshold cross). */
  const headerCollapsed = useSharedValue(0);
  const compactTitleOpacity = useSharedValue(0);

  useScrollToTop(scrollRef);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      const y = event.contentOffset.y;

      if (y >= collapseThreshold && headerCollapsed.value < 0.5) {
        headerCollapsed.value = withTiming(1, collapseAnimation);
        compactTitleOpacity.value = withDelay(
          TAB_SCREEN_COMPACT_TITLE_FADE_IN_DELAY_MS,
          withTiming(1, collapseAnimation),
        );
      } else if (y < collapseExpandBelow && headerCollapsed.value > 0.5) {
        headerCollapsed.value = withTiming(0, collapseAnimation);
        compactTitleOpacity.value = withTiming(0, collapseAnimation);
      }
    },
  });

  const largeTitleStyle = useAnimatedStyle(() => ({
    opacity: 1 - headerCollapsed.value,
  }));

  const barRevealStyle = useAnimatedStyle(() => ({
    opacity: headerCollapsed.value,
  }));

  const compactTitleStyle = useAnimatedStyle(() => ({
    opacity: compactTitleOpacity.value,
    transform: [
      {
        translateY: (1 - compactTitleOpacity.value) * 4,
      },
    ],
  }));

  const contentTopPadding = insets.top + TAB_SCREEN_CONTENT_TOP_EXTRA;
  const stickyBarContentHeight = isWeb
    ? TAB_SCREEN_STICKY_BAR_HEIGHT
    : TAB_SCREEN_STICKY_BAR_HEIGHT_NATIVE;
  const stickyHeight = insets.top + stickyBarContentHeight;
  const chromeHeight = stickyHeight + TAB_SCREEN_HEADER_EDGE_MASK_HEIGHT;

  return (
    <View style={styles.root}>
      <View
        pointerEvents="box-none"
        style={[styles.stickyOverlay, { height: chromeHeight }]}
      >
        <StickyHeaderChrome
          chromeHeight={chromeHeight}
          barHeight={stickyHeight}
          revealStyle={barRevealStyle}
        />

        <View
          style={[
            styles.stickyInner,
            isWeb ? styles.stickyInnerWeb : styles.stickyInnerNative,
            {
              paddingTop: insets.top,
              height: stickyHeight,
            },
          ]}
        >
          <View style={styles.column}>
            <Animated.Text
              style={[styles.compactTitle, compactTitleStyle]}
              numberOfLines={1}
            >
              {title}
            </Animated.Text>
          </View>
        </View>
      </View>

      <Animated.ScrollView
        ref={scrollRef}
        style={styles.scroll}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: contentTopPadding,
            paddingBottom: tabBarHeight + 28,
          },
          contentContainerStyle,
        ]}
      >
        <Animated.Text
          style={[styles.largeTitle, largeTitleStyle]}
          accessibilityRole="header"
        >
          {title}
        </Animated.Text>
        {children}
      </Animated.ScrollView>
    </View>
  );
};

export default memo(TabScreenScroll);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.screen,
  },
  scroll: {
    flex: 1,
    backgroundColor: theme.screen,
  },
  content: {
    paddingHorizontal: TAB_SCREEN_HORIZONTAL_PADDING,
    maxWidth: TAB_SCREEN_CONTENT_MAX_WIDTH,
    alignSelf: "center",
    width: "100%",
  },
  largeTitle: {
    fontSize: TAB_SCREEN_LARGE_TITLE_FONT_SIZE,
    fontWeight: "700",
    fontFamily: "monospace",
    color: theme.textPrimary,
    letterSpacing: 1,
    marginBottom: TAB_SCREEN_LARGE_TITLE_BOTTOM_GAP,
  },
  stickyOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    overflow: "hidden",
  },
  stickyChrome: {
    ...StyleSheet.absoluteFillObject,
  },
  stickyChromeFill: {
    backgroundColor: theme.stickyScrim,
  },
  stickyChromeFillIos: {
    backgroundColor: "rgba(0, 0, 0, 0.22)",
  },
  stickyInner: {
    justifyContent: "center",
  },
  stickyInnerWeb: {
    paddingBottom: 10,
    justifyContent: "flex-end",
  },
  stickyInnerNative: {
    paddingBottom: TAB_SCREEN_STICKY_BAR_PADDING_BOTTOM_NATIVE,
  },
  column: {
    width: "100%",
    maxWidth: TAB_SCREEN_CONTENT_MAX_WIDTH,
    alignSelf: "center",
    alignItems: "center",
    paddingHorizontal: TAB_SCREEN_HORIZONTAL_PADDING,
  },
  compactTitle: {
    width: "100%",
    fontSize: TAB_SCREEN_COMPACT_TITLE_FONT_SIZE,
    fontWeight: "700",
    fontFamily: "monospace",
    color: theme.textPrimary,
    letterSpacing: 1,
    textAlign: "center",
  },
});

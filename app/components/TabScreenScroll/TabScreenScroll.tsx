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
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type AnimatedStyle,
} from "react-native-reanimated";
import {
  TAB_SCREEN_COMPACT_TITLE_FONT_SIZE,
  TAB_SCREEN_CONTENT_MAX_WIDTH,
  TAB_SCREEN_CONTENT_TOP_EXTRA,
  TAB_SCREEN_HORIZONTAL_PADDING,
  TAB_SCREEN_HEADER_EDGE_MASK_HEIGHT,
  TAB_SCREEN_LARGE_TITLE_BOTTOM_GAP,
  TAB_SCREEN_LARGE_TITLE_FONT_SIZE,
  TAB_SCREEN_STICKY_BAR_HEIGHT,
  TAB_SCREEN_STICKY_BLUR_INTENSITY_IOS,
  TAB_SCREEN_TITLE_COLLAPSE_RANGE,
} from "../../constants/tabScreenLayout";
import { theme } from "../../utils/theme";

export type TabScreenScrollProps = {
  /** Large title shown at top; collapses to compact sticky header on scroll. */
  title: string;
  children: React.ReactNode;
  /** Appended to base `contentContainerStyle` (e.g. `{ flexGrow: 1 }`). */
  contentContainerStyle?: StyleProp<ViewStyle>;
};

const collapseRange = TAB_SCREEN_TITLE_COLLAPSE_RANGE;
const isWeb = Platform.OS === "web";

/** Bar appears only after the large title has scrolled away. */
const barRevealStart = collapseRange * 0.58;
const barRevealEnd = collapseRange * 0.94;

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
  const scrollRef = useRef<React.ComponentRef<typeof Animated.ScrollView>>(null);
  const scrollY = useSharedValue(0);

  useScrollToTop(scrollRef);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const largeTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [barRevealStart - 14, barRevealStart],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));

  const barRevealStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [barRevealStart, barRevealEnd],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));

  const compactTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [barRevealStart, barRevealEnd],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [barRevealStart, barRevealEnd],
          [4, 0],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const webChromeRevealStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [6, collapseRange * 0.85],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));

  const contentTopPadding = insets.top + TAB_SCREEN_CONTENT_TOP_EXTRA;
  const stickyHeight = insets.top + TAB_SCREEN_STICKY_BAR_HEIGHT;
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
          revealStyle={isWeb ? webChromeRevealStyle : barRevealStyle}
        />

        <View
          style={[
            styles.stickyInner,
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
    justifyContent: "flex-end",
    paddingBottom: 10,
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

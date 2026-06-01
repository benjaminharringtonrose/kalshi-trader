import React, { memo, useRef, type FC } from "react";
import {
  Platform,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import HapticPressable from "../HapticPressable/HapticPressable";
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
  TAB_SCREEN_STICKY_BAR_PADDING_BOTTOM,
  TAB_SCREEN_STICKY_BLUR_INTENSITY_IOS,
} from "../../constants/tabScreenLayout";
import { theme } from "../../utils/theme";

const BACK_ICON_SIZE_LARGE = 24;
const BACK_ICON_SIZE_COMPACT = 16;

export type TabScreenScrollProps = {
  /** Large title shown at top; collapses to compact sticky header on scroll. */
  title: string;
  children: React.ReactNode;
  /** Appended to base `contentContainerStyle` (e.g. `{ flexGrow: 1 }`). */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** When set, shows a back control (stack detail screens). */
  onBackPress?: () => void;
};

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

function maskLocationsForChrome(chromeHeight: number, barHeight: number) {
  const maskSolidStop = Math.min(
    0.9,
    Math.max(0.55, (barHeight - 1) / chromeHeight),
  );
  return [0, maskSolidStop, 1] as const;
}

/** Translucent header fill with bottom edge masked to transparent. */
const StickyHeaderChrome: FC<StickyHeaderChromeProps> = ({
  chromeHeight,
  barHeight,
  revealStyle,
}) => {
  const maskLocations = maskLocationsForChrome(chromeHeight, barHeight);
  const scrim = theme.stickyScrim;
  const isIos = Platform.OS === "ios";

  const chromeFill = (
    <View style={StyleSheet.absoluteFill}>
      {isIos ? (
        <BlurView
          intensity={TAB_SCREEN_STICKY_BLUR_INTENSITY_IOS}
          tint="dark"
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View
        style={[
          StyleSheet.absoluteFill,
          isIos ? styles.stickyChromeFillIos : styles.stickyChromeFill,
        ]}
      />
    </View>
  );

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.stickyChrome, revealStyle]}
    >
      {Platform.OS === "web" ? (
        <LinearGradient
          pointerEvents="none"
          colors={[scrim, scrim, "rgba(0, 0, 0, 0)"]}
          locations={[...maskLocations]}
          style={StyleSheet.absoluteFill}
        />
      ) : (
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
          {chromeFill}
        </MaskedView>
      )}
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
  onBackPress,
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
          revealStyle={barRevealStyle}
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
            <View style={styles.compactTitleRow}>
              {onBackPress ? (
                <Animated.View style={compactTitleStyle}>
                  <HapticPressable
                    onPress={onBackPress}
                    style={styles.backBtn}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Go back"
                  >
                    <Ionicons
                      name="chevron-back"
                      size={BACK_ICON_SIZE_COMPACT}
                      color={theme.accent}
                    />
                  </HapticPressable>
                </Animated.View>
              ) : null}
              <Animated.Text
                style={[
                  styles.compactTitle,
                  compactTitleStyle,
                  onBackPress && styles.compactTitleWithBack,
                ]}
                numberOfLines={1}
              >
                {title}
              </Animated.Text>
            </View>
          </View>
        </View>
      </View>

      <Animated.ScrollView
        ref={scrollRef}
        style={[styles.scroll, Platform.OS === "web" && styles.scrollWeb]}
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
        <Animated.View
          style={[
            onBackPress ? styles.largeTitleRow : undefined,
            largeTitleStyle,
          ]}
        >
          {onBackPress ? (
            <HapticPressable
              onPress={onBackPress}
              style={styles.backBtnLarge}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons
                name="chevron-back"
                size={BACK_ICON_SIZE_LARGE}
                color={theme.accent}
              />
            </HapticPressable>
          ) : null}
          <Animated.Text
            style={[
              styles.largeTitle,
              onBackPress && styles.largeTitleWithBack,
            ]}
            accessibilityRole="header"
            numberOfLines={2}
          >
            {title}
          </Animated.Text>
        </Animated.View>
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
  scrollWeb: {
    // @ts-expect-error RN Web CSS — contain overscroll on the scroll view, not the document
    overscrollBehavior: "contain",
  },
  content: {
    paddingHorizontal: TAB_SCREEN_HORIZONTAL_PADDING,
    maxWidth: TAB_SCREEN_CONTENT_MAX_WIDTH,
    alignSelf: "center",
    width: "100%",
  },
  largeTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: TAB_SCREEN_LARGE_TITLE_BOTTOM_GAP,
    width: "100%",
  },
  largeTitle: {
    fontSize: TAB_SCREEN_LARGE_TITLE_FONT_SIZE,
    fontWeight: "600",
    fontFamily: "monospace",
    color: theme.textPrimary,
    letterSpacing: 1,
    marginBottom: TAB_SCREEN_LARGE_TITLE_BOTTOM_GAP,
  },
  largeTitleWithBack: {
    flex: 1,
    marginBottom: 0,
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
    paddingBottom: TAB_SCREEN_STICKY_BAR_PADDING_BOTTOM,
  },
  column: {
    width: "100%",
    maxWidth: TAB_SCREEN_CONTENT_MAX_WIDTH,
    alignSelf: "center",
    alignItems: "center",
    paddingHorizontal: TAB_SCREEN_HORIZONTAL_PADDING,
  },
  compactTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    gap: 4,
  },
  compactTitle: {
    flex: 1,
    fontSize: TAB_SCREEN_COMPACT_TITLE_FONT_SIZE,
    fontWeight: "600",
    fontFamily: "monospace",
    color: theme.textPrimary,
    letterSpacing: 1,
    textAlign: "left",
  },
  compactTitleWithBack: {
    paddingRight: 8,
  },
  backBtn: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 2,
  },
  backBtnLarge: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -4,
    flexShrink: 0,
  },
});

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
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import {
  TAB_SCREEN_COMPACT_TITLE_FONT_SIZE,
  TAB_SCREEN_CONTENT_MAX_WIDTH,
  TAB_SCREEN_CONTENT_TOP_EXTRA,
  TAB_SCREEN_HORIZONTAL_PADDING,
  TAB_SCREEN_LARGE_TITLE_BOTTOM_GAP,
  TAB_SCREEN_LARGE_TITLE_FONT_SIZE,
  TAB_SCREEN_STICKY_BAR_HEIGHT,
  TAB_SCREEN_STICKY_BLUR_INTENSITY_ANDROID,
  TAB_SCREEN_STICKY_BLUR_INTENSITY_IOS,
  TAB_SCREEN_STICKY_HEADER_TINT_FADE_HEIGHT,
  TAB_SCREEN_STICKY_SHADOW_HEIGHT,
  TAB_SCREEN_STICKY_SHADOW_OVERLAP,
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
      [0, collapseRange * 0.75],
      [1, 0],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [0, collapseRange],
          [0, -8],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const stickyRevealStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [6, collapseRange * 0.85],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));

  const compactTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [collapseRange * 0.35, collapseRange],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [collapseRange * 0.35, collapseRange],
          [6, 0],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const stickyDropShadowStyle = useAnimatedStyle(() => {
    const progress = interpolate(
      scrollY.value,
      [8, collapseRange * 0.85],
      [0, 1],
      Extrapolation.CLAMP,
    );
    return {
      opacity: progress,
      shadowOpacity: progress * 0.32,
      shadowRadius: 3 + progress * 5,
      shadowOffset: { width: 0, height: 1 + progress * 3 },
    };
  });

  const contentTopPadding = insets.top + TAB_SCREEN_CONTENT_TOP_EXTRA;
  const stickyHeight = insets.top + TAB_SCREEN_STICKY_BAR_HEIGHT;
  const shadowFadeTop = stickyHeight - TAB_SCREEN_STICKY_SHADOW_OVERLAP;
  const shadowFadeHeight =
    TAB_SCREEN_STICKY_SHADOW_HEIGHT + TAB_SCREEN_STICKY_SHADOW_OVERLAP;

  return (
    <View style={styles.root}>
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.stickyOverlay,
          { height: stickyHeight },
          Platform.OS === "ios" ? stickyDropShadowStyle : undefined,
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[styles.stickyBackgroundLayer, stickyRevealStyle]}
        >
          {Platform.OS === "ios" || Platform.OS === "android" ? (
            <>
              <BlurView
                intensity={
                  Platform.OS === "ios"
                    ? TAB_SCREEN_STICKY_BLUR_INTENSITY_IOS
                    : TAB_SCREEN_STICKY_BLUR_INTENSITY_ANDROID
                }
                tint="dark"
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.stickyBlurTint} />
              <LinearGradient
                pointerEvents="none"
                colors={["rgba(0, 0, 0, 0.28)", "rgba(0, 0, 0, 0)"]}
                style={styles.stickyHeaderTintFade}
              />
            </>
          ) : (
            <LinearGradient
              pointerEvents="none"
              colors={[
                theme.stickyScrim,
                theme.stickyScrim,
                "rgba(0, 0, 0, 0)",
              ]}
              locations={[0, 0.72, 1]}
              style={StyleSheet.absoluteFill}
            />
          )}
        </Animated.View>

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

        <Animated.View
          pointerEvents="none"
          style={[
            styles.stickyShadowFade,
            {
              top: shadowFadeTop,
              height: shadowFadeHeight,
            },
            stickyRevealStyle,
          ]}
        >
          <LinearGradient
            colors={[
              "rgba(0, 0, 0, 0.38)",
              "rgba(0, 0, 0, 0.28)",
              "rgba(0, 0, 0, 0.12)",
              "rgba(0, 0, 0, 0)",
            ]}
            locations={[0, 0.22, 0.58, 1]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </Animated.View>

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
    overflow: "visible",
    ...(Platform.OS === "ios"
      ? {
          shadowColor: theme.shadow,
        }
      : {}),
  },
  stickyBackgroundLayer: {
    ...StyleSheet.absoluteFillObject,
    overflow: "hidden",
  },
  stickyBlurTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0, 0, 0, 0.28)",
  },
  stickyHeaderTintFade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: TAB_SCREEN_STICKY_HEADER_TINT_FADE_HEIGHT,
  },
  stickyInner: {
    justifyContent: "flex-end",
    paddingBottom: 10,
  },
  column: {
    width: "100%",
    maxWidth: TAB_SCREEN_CONTENT_MAX_WIDTH,
    alignSelf: "center",
    paddingHorizontal: TAB_SCREEN_HORIZONTAL_PADDING,
  },
  compactTitle: {
    fontSize: TAB_SCREEN_COMPACT_TITLE_FONT_SIZE,
    fontWeight: "700",
    fontFamily: "monospace",
    color: theme.textPrimary,
    letterSpacing: 1,
  },
  stickyShadowFade: {
    position: "absolute",
    left: 0,
    right: 0,
  },
});

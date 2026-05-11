import React, { useRef } from "react";
import {
  Animated,
  View,
  Text,
  StyleSheet,
  Platform,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";

export const STICKY_HEADER_SCROLL_RANGE = 56;
export const STICKY_HEADER_EDGE_PADDING = 10;
/** Extra space below safe-area before scroll body (matches dashboard). */
export const TAB_SCREEN_CONTENT_TOP_EXTRA = 8;

export const tabScreenLargeHeaderStyle = StyleSheet.create({
  text: {
    color: "#e5e7eb",
    fontSize: 20,
    fontWeight: "700",
    fontFamily: "monospace",
    marginBottom: 12,
    letterSpacing: 2,
  },
}).text;

export type TabScreenWithStickyHeaderProps = {
  stickyTitle: string;
  children: React.ReactNode;
  /** Appended to base `contentContainerStyle` (e.g. `{ flexGrow: 1 }`). */
  contentContainerStyle?: StyleProp<ViewStyle>;
};

/**
 * Scroll + safe-area top padding + condensed sticky header (fade/slide on scroll).
 * Shared by Dashboard, Controls, and Analysis tabs.
 */
export default function TabScreenWithStickyHeader({
  stickyTitle,
  children,
  contentContainerStyle,
}: TabScreenWithStickyHeaderProps) {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const scrollY = useRef(new Animated.Value(0)).current;

  const stickyOpacity = scrollY.interpolate({
    inputRange: [0, STICKY_HEADER_SCROLL_RANGE * 0.35, STICKY_HEADER_SCROLL_RANGE],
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
            paddingTop: insets.top + STICKY_HEADER_EDGE_PADDING,
            opacity: stickyOpacity,
            transform: [{ translateY: stickyTranslateY }],
          },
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
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#030712",
  },
  scroll: {
    flex: 1,
    backgroundColor: "#030712",
  },
  content: {
    paddingHorizontal: 16,
    maxWidth: 1200,
    alignSelf: "center",
    width: "100%",
  },
  stickyHeaderOuter: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    paddingBottom: STICKY_HEADER_EDGE_PADDING,
    backgroundColor: "rgba(3, 7, 18, 0.92)",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(148, 163, 184, 0.25)",
  },
  stickyHeaderInner: {
    width: "100%",
    paddingHorizontal: 16,
  },
  stickyHeaderInnerWeb: {
    maxWidth: 1200,
    alignSelf: "center",
  },
  stickyTitle: {
    color: "#e5e7eb",
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.5,
  },
});

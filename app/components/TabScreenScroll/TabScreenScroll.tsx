import React, { memo, useRef, type FC } from "react";
import {
  ScrollView,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useScrollToTop } from "@react-navigation/native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import {
  TAB_SCREEN_CONTENT_MAX_WIDTH,
  TAB_SCREEN_HORIZONTAL_PADDING,
} from "../../constants/tabScreenLayout";
import { theme } from "../../utils/theme";

export type TabScreenScrollProps = {
  children: React.ReactNode;
  /** Appended to base `contentContainerStyle` (e.g. `{ flexGrow: 1 }`). */
  contentContainerStyle?: StyleProp<ViewStyle>;
};

/**
 * Tab screen scroll container sized for the floating tab bar.
 * Use with native-stack `headerLargeTitleEnabled` (iOS): `contentInsetAdjustmentBehavior="automatic"`.
 */
const TabScreenScroll: FC<TabScreenScrollProps> = ({
  children,
  contentContainerStyle,
}) => {
  const tabBarHeight = useBottomTabBarHeight();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useScrollToTop(scrollRef);

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentInsetAdjustmentBehavior="automatic"
      scrollEventThrottle={16}
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: tabBarHeight + 28 },
        contentContainerStyle,
      ]}
    >
      {children}
    </ScrollView>
  );
};

export default memo(TabScreenScroll);

const styles = StyleSheet.create({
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
});

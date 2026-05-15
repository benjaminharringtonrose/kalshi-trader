import React, { memo, useCallback } from "react";
import { Platform, View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import type { BottomTabNavigationOptions } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AnimatedTabBarButton from "../components/AnimatedTabBarButton";
import TabBarBlurBackground from "../components/TabBarBlurBackground";
import DashboardScreen from "../screens/DashboardScreen";
import ControlsTabScreen from "../screens/ControlsTabScreen";
import AnalysisTabScreen from "../screens/AnalysisTabScreen";
import { theme } from "../lib/theme";

export type RootTabParamList = {
  Dashboard: undefined;
  Controls: undefined;
  Analysis: undefined;
};

const Tab = createBottomTabNavigator<RootTabParamList>();

const ACCENT = theme.accent;

const isWeb = Platform.OS === "web";

function iconFocusBubbleStyle(focused: boolean) {
  const ph = isWeb ? 16 : 10;
  const pv = isWeb ? 8 : 5;
  return {
    backgroundColor: focused
      ? "rgba(165, 180, 252, 0.2)"
      : "transparent",
    paddingHorizontal: ph,
    paddingTop: pv,
    paddingBottom: pv,
    borderRadius: 999,
  };
}

/** Stable instance so the tab bar does not remount BlurView on every navigator render. */
const TabBarBackground = memo(function TabBarBackground() {
  return <TabBarBlurBackground />;
});

function renderTabBarBackground() {
  return <TabBarBackground />;
}

/** `tabBarIcon` must be a function — TabBarIcon calls it as `renderIcon({ focused, color, size })` (see @react-navigation/bottom-tabs TabBarIcon). */
function renderDashboardTabIcon({
  color,
  focused,
  size: _size,
}: {
  color: string;
  focused: boolean;
  size: number;
}) {
  return (
    <View style={iconFocusBubbleStyle(focused)}>
      <Ionicons
        name={focused ? "pulse" : "pulse-outline"}
        size={23}
        color={focused ? ACCENT : color}
      />
    </View>
  );
}

function renderControlsTabIcon({
  color,
  focused,
  size: _size,
}: {
  color: string;
  focused: boolean;
  size: number;
}) {
  return (
    <View style={iconFocusBubbleStyle(focused)}>
      <Ionicons
        name={focused ? "options" : "options-outline"}
        size={23}
        color={focused ? ACCENT : color}
      />
    </View>
  );
}

function renderAnalysisTabIcon({
  color,
  focused,
  size: _size,
}: {
  color: string;
  focused: boolean;
  size: number;
}) {
  return (
    <View style={iconFocusBubbleStyle(focused)}>
      <Ionicons
        name={focused ? "bar-chart" : "bar-chart-outline"}
        size={23}
        color={focused ? ACCENT : color}
      />
    </View>
  );
}

const tabBarIconStyleWeb = {
  alignSelf: "center" as const,
  alignItems: "center" as const,
  justifyContent: "center" as const,
  width: 56,
  minHeight: 48,
};

const tabBarIconStyleMobile = {
  alignSelf: "center" as const,
  alignItems: "center" as const,
  justifyContent: "center" as const,
  width: 48,
  minHeight: 42,
};

const tabBarItemStyleWeb = { paddingTop: 6, paddingBottom: 6 };
const tabBarItemStyleMobile = { paddingTop: 2, paddingBottom: 2 };

const tabScreenOptionsBase: BottomTabNavigationOptions = {
  headerShown: false,
  tabBarActiveTintColor: ACCENT,
  tabBarInactiveTintColor: "#94a3b8",
  tabBarShowLabel: false,
  tabBarHideOnKeyboard: true,
  tabBarIconStyle: isWeb ? tabBarIconStyleWeb : tabBarIconStyleMobile,
  tabBarItemStyle: isWeb ? tabBarItemStyleWeb : tabBarItemStyleMobile,
  tabBarBackground: renderTabBarBackground,
  tabBarButton: (props) => <AnimatedTabBarButton {...props} />,
  sceneStyle: {
    backgroundColor: theme.screen,
  },
  animation: "none",
};

export default function RootTabs() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === "web" ? 12 : 8);

  const tabBarStyle = React.useMemo(() => {
    if (isWeb) {
      return {
        position: "absolute" as const,
        left: 14,
        right: 14,
        bottom: bottomInset,
        minHeight: 72,
        paddingTop: 8,
        paddingBottom: 10,
        borderTopWidth: 0,
        borderRadius: 28,
        backgroundColor: "transparent",
        elevation: 24,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.45,
        shadowRadius: 24,
      };
    }
    return {
      position: "absolute" as const,
      left: 8,
      right: 8,
      bottom: bottomInset,
      minHeight: 56,
      paddingTop: 4,
      paddingBottom: 6,
      borderTopWidth: 0,
      borderRadius: 24,
      backgroundColor: "transparent",
      elevation: 24,
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.4,
      shadowRadius: 18,
    };
  }, [bottomInset]);

  const screenOptions = useCallback(
    (): BottomTabNavigationOptions => ({
      ...tabScreenOptionsBase,
      tabBarStyle,
    }),
    [tabBarStyle],
  );

  return (
    <Tab.Navigator screenOptions={screenOptions}>
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{
          title: "Dashboard",
          tabBarIcon: renderDashboardTabIcon,
        }}
      />
      <Tab.Screen
        name="Controls"
        component={ControlsTabScreen}
        options={{
          title: "Controls",
          tabBarIcon: renderControlsTabIcon,
        }}
      />
      <Tab.Screen
        name="Analysis"
        component={AnalysisTabScreen}
        options={{
          title: "Analysis",
          tabBarIcon: renderAnalysisTabIcon,
        }}
      />
    </Tab.Navigator>
  );
}

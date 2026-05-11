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

export type RootTabParamList = {
  Dashboard: undefined;
  Controls: undefined;
  Analysis: undefined;
};

const Tab = createBottomTabNavigator<RootTabParamList>();

const ACCENT = "#a5b4fc";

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
    <View
      style={{
        backgroundColor: focused
          ? "rgba(165, 180, 252, 0.2)"
          : "transparent",
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 8,
        borderRadius: 999,
      }}
    >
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
    <View
      style={{
        backgroundColor: focused
          ? "rgba(165, 180, 252, 0.2)"
          : "transparent",
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 8,
        borderRadius: 999,
      }}
    >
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
    <View
      style={{
        backgroundColor: focused
          ? "rgba(165, 180, 252, 0.2)"
          : "transparent",
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 8,
        borderRadius: 999,
      }}
    >
      <Ionicons
        name={focused ? "bar-chart" : "bar-chart-outline"}
        size={23}
        color={focused ? ACCENT : color}
      />
    </View>
  );
}

const tabScreenOptions: BottomTabNavigationOptions = {
  headerShown: false,
  tabBarActiveTintColor: ACCENT,
  tabBarInactiveTintColor: "#94a3b8",
  tabBarShowLabel: false,
  tabBarHideOnKeyboard: true,
  tabBarIconStyle: {
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    width: 56,
    minHeight: 48,
  },
  tabBarItemStyle: {
    paddingTop: 6,
    paddingBottom: 6,
  },
  tabBarBackground: renderTabBarBackground,
  tabBarButton: (props) => <AnimatedTabBarButton {...props} />,
  sceneStyle: {
    backgroundColor: "#030712",
  },
  animation: "none",
};

export default function RootTabs() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === "web" ? 12 : 8);

  const tabBarStyle = React.useMemo(
    () => ({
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
    }),
    [bottomInset],
  );

  const screenOptions = useCallback(
    (): BottomTabNavigationOptions => ({
      ...tabScreenOptions,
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

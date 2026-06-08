import React, { useCallback } from "react";
import { View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import type {
  BottomTabBarProps,
  BottomTabNavigationOptions,
} from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import AppTabBar from "../components/AppTabBar/AppTabBar";
import {
  TAB_BAR_ICON_BUBBLE_PADDING_H,
  TAB_BAR_ICON_BUBBLE_PADDING_V,
} from "../components/AppTabBar/constants";
import {
  AnalysisStackNavigator,
  ControlsStackNavigator,
  DashboardStackNavigator,
} from "./TabStacks";
import { theme } from "../utils/theme";

export type RootTabParamList = {
  Dashboard: undefined;
  Controls: undefined;
  Analysis: undefined;
};

const Tab = createBottomTabNavigator<RootTabParamList>();

const ACCENT = theme.accent;

function iconFocusBubbleStyle(focused: boolean) {
  return {
    backgroundColor: focused ? theme.tabBarIconBubble : theme.transparent,
    paddingHorizontal: TAB_BAR_ICON_BUBBLE_PADDING_H,
    paddingTop: TAB_BAR_ICON_BUBBLE_PADDING_V,
    paddingBottom: TAB_BAR_ICON_BUBBLE_PADDING_V,
    borderRadius: 999,
  };
}

function renderAppTabBar(props: BottomTabBarProps) {
  return <AppTabBar {...props} />;
}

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

export default function RootTabs() {
  const screenOptions = useCallback(
    (): BottomTabNavigationOptions => ({
      headerShown: false,
      tabBarActiveTintColor: ACCENT,
      tabBarInactiveTintColor: theme.tabBarInactive,
      tabBarShowLabel: false,
      tabBarHideOnKeyboard: true,
      sceneStyle: {
        backgroundColor: theme.screen,
      },
      animation: "none",
    }),
    [],
  );

  return (
    <Tab.Navigator screenOptions={screenOptions} tabBar={renderAppTabBar}>
      <Tab.Screen
        name="Dashboard"
        component={DashboardStackNavigator}
        options={{
          title: "Dashboard",
          tabBarIcon: renderDashboardTabIcon,
        }}
      />
      <Tab.Screen
        name="Controls"
        component={ControlsStackNavigator}
        options={{
          title: "Controls",
          tabBarIcon: renderControlsTabIcon,
        }}
      />
      <Tab.Screen
        name="Analysis"
        component={AnalysisStackNavigator}
        options={{
          title: "Analysis",
          tabBarIcon: renderAnalysisTabIcon,
        }}
      />
    </Tab.Navigator>
  );
}

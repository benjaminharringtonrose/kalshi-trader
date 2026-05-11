import React from "react";
import { Platform, View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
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

export default function RootTabs() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === "web" ? 12 : 8);

  return (
    <Tab.Navigator
      detachInactiveScreens={false}
      screenOptions={{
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
        tabBarStyle: {
          position: "absolute",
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
        },
        tabBarBackground: () => <TabBarBlurBackground />,
        tabBarButton: (props) => <AnimatedTabBarButton {...props} />,
        sceneStyle: {
          backgroundColor: "#030712",
        },
        animation: "none",
      }}
    >
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{
          title: "Dashboard",
          tabBarIcon: ({ color, focused }) => (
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
          ),
        }}
      />
      <Tab.Screen
        name="Controls"
        component={ControlsTabScreen}
        options={{
          title: "Controls",
          tabBarIcon: ({ color, focused }) => (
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
          ),
        }}
      />
      <Tab.Screen
        name="Analysis"
        component={AnalysisTabScreen}
        options={{
          title: "Analysis",
          tabBarIcon: ({ color, focused }) => (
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
          ),
        }}
      />
    </Tab.Navigator>
  );
}

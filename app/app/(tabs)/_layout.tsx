import React from "react";
import { Platform, View } from "react-native";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AnimatedTabBarButton from "../../components/AnimatedTabBarButton";
import TabBarBlurBackground from "../../components/TabBarBlurBackground";

const ACCENT = "#a5b4fc";

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === "web" ? 12 : 8);

  return (
    <Tabs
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
          /** RN can collapse icon slot without this → icons clipped under the pill background. */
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
          /** Icon 23 + bubble padding 16 + item padding + safe layout slack (was clipping on iOS). */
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
        /**
         * Avoid `shift` / `fade` tab transitions: they drive scene opacity via
         * `SceneStyleInterpolators` and can rarely stick at 0 → black screen after switching tabs.
         */
        animation: "none",
      }}
    >
      <Tabs.Screen
        name="index"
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
      <Tabs.Screen
        name="controls"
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
      <Tabs.Screen
        name="analysis"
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
    </Tabs>
  );
}

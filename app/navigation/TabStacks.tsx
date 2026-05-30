import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import DashboardScreen from "../screens/DashboardScreen";
import AssetDetailScreen from "../screens/AssetDetailScreen";
import ControlsTabScreen from "../screens/ControlsTabScreen";
import AnalysisTabScreen from "../screens/AnalysisTabScreen";
import { tabNativeStackScreenOptions } from "./nativeStackScreenOptions";

export type DashboardStackParamList = {
  DashboardMain: undefined;
  AssetDetail: {
    coinbaseProductId: string;
    symbol: string;
    kalshiPrefix: string;
    label: string;
  };
};

export type ControlsStackParamList = {
  ControlsMain: undefined;
};

export type AnalysisStackParamList = {
  AnalysisMain: undefined;
};

const DashboardStack = createNativeStackNavigator<DashboardStackParamList>();
const ControlsStack = createNativeStackNavigator<ControlsStackParamList>();
const AnalysisStack = createNativeStackNavigator<AnalysisStackParamList>();

export function DashboardStackNavigator() {
  return (
    <DashboardStack.Navigator screenOptions={tabNativeStackScreenOptions}>
      <DashboardStack.Screen
        name="DashboardMain"
        component={DashboardScreen}
        options={{ title: "DASHBOARD" }}
      />
      <DashboardStack.Screen
        name="AssetDetail"
        component={AssetDetailScreen}
        options={{ title: "ASSET" }}
      />
    </DashboardStack.Navigator>
  );
}

export function ControlsStackNavigator() {
  return (
    <ControlsStack.Navigator screenOptions={tabNativeStackScreenOptions}>
      <ControlsStack.Screen
        name="ControlsMain"
        component={ControlsTabScreen}
        options={{ title: "CONTROLS" }}
      />
    </ControlsStack.Navigator>
  );
}

export function AnalysisStackNavigator() {
  return (
    <AnalysisStack.Navigator screenOptions={tabNativeStackScreenOptions}>
      <AnalysisStack.Screen
        name="AnalysisMain"
        component={AnalysisTabScreen}
        options={{ title: "ANALYTICS" }}
      />
    </AnalysisStack.Navigator>
  );
}

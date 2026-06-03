import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import DashboardScreen from "../screens/DashboardScreen";
import AssetDetailScreen from "../screens/AssetDetailScreen";
import ControlsTabScreen from "../screens/ControlsTabScreen";
import ControlsPaperTradingScreen from "../screens/controls/ControlsPaperTradingScreen";
import AnalysisTabScreen from "../screens/AnalysisTabScreen";
import { ControlsFormProvider } from "../context/ControlsFormContext";
import RuntimeScopePickerSheet from "../components/ControlsLanding/RuntimeScopePickerSheet";
import {
  ControlsAiModelScreen,
  ControlsCashLimitsScreen,
  ControlsEarlyClScreen,
  ControlsEarlyTpScreen,
  ControlsEntryGuardsScreen,
  ControlsHighEdgeDeferScreen,
  ControlsImpliedAskScreen,
  ControlsLossStreakScreen,
  ControlsMaxOpenPositionsScreen,
  ControlsNotificationsScreen,
  ControlsPositionSizingScreen,
  ControlsRestrictedHoursScreen,
  ControlsRsiExhaustionScreen,
  ControlsScanMarketsScreen,
  ControlsStopLossScreen,
  ControlsTimeWindowsScreen,
  ControlsTopUpScreen,
} from "../screens/controls/controlDetailScreens";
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
  ControlsCashLimits: undefined;
  ControlsTimeWindows: undefined;
  ControlsRestrictedHours: undefined;
  ControlsEntryGuards: undefined;
  ControlsImpliedAsk: undefined;
  ControlsPositionSizing: undefined;
  ControlsRsiExhaustion: undefined;
  ControlsHighEdgeDefer: undefined;
  ControlsScanMarkets: undefined;
  ControlsNotifications: undefined;
  ControlsAiModel: undefined;
  ControlsMaxOpenPositions: undefined;
  ControlsLossStreak: undefined;
  ControlsTopUp: undefined;
  ControlsStopLoss: undefined;
  ControlsEarlyTp: undefined;
  ControlsEarlyCl: undefined;
  ControlsPaperTrading: undefined;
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
    <ControlsFormProvider>
      <ControlsStack.Navigator screenOptions={tabNativeStackScreenOptions}>
    <ControlsStack.Screen
      name="ControlsMain"
      component={ControlsTabScreen}
      options={{ title: "CONTROLS" }}
    />
    <ControlsStack.Screen
      name="ControlsCashLimits"
      component={ControlsCashLimitsScreen}
    />
    <ControlsStack.Screen
      name="ControlsTimeWindows"
      component={ControlsTimeWindowsScreen}
    />
    <ControlsStack.Screen
      name="ControlsRestrictedHours"
      component={ControlsRestrictedHoursScreen}
    />
    <ControlsStack.Screen
      name="ControlsEntryGuards"
      component={ControlsEntryGuardsScreen}
    />
    <ControlsStack.Screen
      name="ControlsImpliedAsk"
      component={ControlsImpliedAskScreen}
    />
    <ControlsStack.Screen
      name="ControlsPositionSizing"
      component={ControlsPositionSizingScreen}
    />
    <ControlsStack.Screen
      name="ControlsRsiExhaustion"
      component={ControlsRsiExhaustionScreen}
    />
    <ControlsStack.Screen
      name="ControlsHighEdgeDefer"
      component={ControlsHighEdgeDeferScreen}
    />
    <ControlsStack.Screen
      name="ControlsScanMarkets"
      component={ControlsScanMarketsScreen}
    />
    <ControlsStack.Screen
      name="ControlsNotifications"
      component={ControlsNotificationsScreen}
    />
    <ControlsStack.Screen
      name="ControlsAiModel"
      component={ControlsAiModelScreen}
    />
    <ControlsStack.Screen
      name="ControlsMaxOpenPositions"
      component={ControlsMaxOpenPositionsScreen}
    />
    <ControlsStack.Screen
      name="ControlsLossStreak"
      component={ControlsLossStreakScreen}
    />
    <ControlsStack.Screen name="ControlsTopUp" component={ControlsTopUpScreen} />
    <ControlsStack.Screen
      name="ControlsStopLoss"
      component={ControlsStopLossScreen}
    />
    <ControlsStack.Screen
      name="ControlsEarlyTp"
      component={ControlsEarlyTpScreen}
    />
    <ControlsStack.Screen
      name="ControlsEarlyCl"
      component={ControlsEarlyClScreen}
    />
    <ControlsStack.Screen
      name="ControlsPaperTrading"
      component={ControlsPaperTradingScreen}
      options={{ title: "PAPER TRADING" }}
    />
      </ControlsStack.Navigator>
      <RuntimeScopePickerSheet />
    </ControlsFormProvider>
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

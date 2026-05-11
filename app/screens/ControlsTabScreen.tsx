import React from "react";
import { Text } from "react-native";
import TabScreenWithStickyHeader, {
  tabScreenLargeHeaderStyle,
} from "../components/TabScreenWithStickyHeader";
import ControlsScreen from "../components/ControlsScreen";

export default function ControlsTabScreen() {
  return (
    <TabScreenWithStickyHeader
      stickyTitle="CONTROLS"
      contentContainerStyle={{ flexGrow: 1 }}
    >
      <Text style={tabScreenLargeHeaderStyle}>CONTROLS</Text>
      <ControlsScreen />
    </TabScreenWithStickyHeader>
  );
}

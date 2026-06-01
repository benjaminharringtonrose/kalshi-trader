import React from "react";
import { StyleSheet } from "react-native";
import TabScreenScroll from "../components/TabScreenScroll/TabScreenScroll";
import ControlsLandingContent from "../components/ControlsLanding/ControlsLandingContent";

export default function ControlsTabScreen() {
  return (
    <TabScreenScroll title="CONTROLS" contentContainerStyle={styles.container}>
      <ControlsLandingContent />
    </TabScreenScroll>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
  },
});

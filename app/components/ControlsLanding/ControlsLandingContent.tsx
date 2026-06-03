import React, { FC, memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import RuntimeScopeCard from "./RuntimeScopeCard";
import PaperTradingLandingCard from "./PaperTradingLandingCard";
import ControlAreaCard from "./ControlAreaCard";
import { CONTROL_AREAS } from "./controlAreas";
import { useControlsForm } from "../../context/ControlsFormContext";
import type { ControlsStackParamList } from "../../navigation/TabStacks";
import { theme } from "../../utils/theme";

const ControlsLandingContent: FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<ControlsStackParamList>>();
  const { isGlobalScope, getSectionDirty } = useControlsForm();

  return (
    <View style={styles.wrap}>
      <Text style={styles.subtitle}>
        Manage your risk rules and trading constraints in one place.
      </Text>
      <RuntimeScopeCard />
      <PaperTradingLandingCard
        onPress={() => navigation.navigate("ControlsPaperTrading")}
      />
      <Text style={styles.sectionLabel}>CONTROL AREAS</Text>
      <View style={styles.grid}>
        {CONTROL_AREAS.map((area) => {
          return (
            <ControlAreaCard
              key={area.route}
              area={area}
              dirty={getSectionDirty(area.sectionKey)}
              onPress={() => navigation.navigate(area.route)}
            />
          );
        })}
      </View>
    </View>
  );
};

export default memo(ControlsLandingContent);

const styles = StyleSheet.create({
  wrap: {
    paddingBottom: 24,
  },
  subtitle: {
    color: theme.textSlate400,
    fontSize: 13,
    fontFamily: "monospace",
    lineHeight: 20,
    marginBottom: 16,
  },
  sectionLabel: {
    color: theme.textSlate500,
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.4,
    marginBottom: 12,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
});

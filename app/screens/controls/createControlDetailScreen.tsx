import React from "react";
import { useNavigation } from "@react-navigation/native";
import ControlDetailLayout from "../../components/ControlDetail/ControlDetailLayout";
import ControlsDashboard from "../../components/ControlsDashboard/ControlsDashboard";
import {
  controlAreaByRoute,
  type ControlAreaRoute,
} from "../../components/ControlsLanding/controlAreas";
import { useControlsForm } from "../../context/ControlsFormContext";

export function createControlDetailScreen(route: ControlAreaRoute) {
  return function ControlDetailScreen() {
    const navigation = useNavigation();
    const area = controlAreaByRoute(route);
    const {
      getSectionDirty,
      handleSave,
      revertSection,
      isGlobalScope,
    } = useControlsForm();

    if (!area) return null;

    let scopeBanner: string | null = null;
    if (area.globalOnly && !isGlobalScope) {
      scopeBanner =
        "Switch to Global runtime scope to edit these controls.";
    } else if (area.marketOnly && isGlobalScope) {
      scopeBanner =
        "Select a market in Runtime scope to edit per-asset controls.";
    }

    return (
      <ControlDetailLayout
        title={area.title}
        overview={area.overview}
        sectionDirty={getSectionDirty(area.sectionKey)}
        scopeBanner={scopeBanner}
        onBackPress={() => navigation.goBack()}
        onSave={() => void handleSave()}
        onRevert={() => revertSection(area.sectionKey)}
      >
        <ControlsDashboard section={area.sectionKey} />
      </ControlDetailLayout>
    );
  };
}

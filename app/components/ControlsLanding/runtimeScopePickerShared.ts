import { StyleSheet } from "react-native";
import type { DashboardScope } from "../../hooks/useControlsDashboard";
import { theme } from "../../utils/theme";
import {
  C_ACCENT,
  C_BORDER,
  C_BORDER_STRONG,
  C_SURFACE_ELEVATED,
} from "../ControlsDashboard/constants";

export function scopeSubtitle(scope: DashboardScope): string {
  if (scope === "global") return "All markets — default runtime config";
  return `Per-market overrides for ${scope}`;
}

export const runtimeScopePickerStyles = StyleSheet.create({
  surface: {
    backgroundColor: C_SURFACE_ELEVATED,
    borderTopWidth: 1,
    borderColor: C_BORDER_STRONG,
  },
  sheetInner: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  sheetTitle: {
    color: theme.controlLightSurface,
    fontSize: 18,
    fontWeight: "800",
    fontFamily: "monospace",
    marginBottom: 6,
  },
  sheetSub: {
    color: theme.textSlate500,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 16,
    marginBottom: 16,
  },
  list: {
    maxHeight: 420,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C_BORDER,
    marginBottom: 8,
    backgroundColor: theme.overlayHeavy,
  },
  rowSelected: {
    borderColor: theme.accentBorderStrong,
    backgroundColor: "rgba(99, 102, 241, 0.12)",
  },
  rowText: {
    flex: 1,
    marginRight: 8,
  },
  rowTitle: {
    color: theme.textSecondary,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  rowTitleOn: {
    color: C_ACCENT,
  },
  rowSub: {
    color: theme.textSlate500,
    fontSize: 10,
    fontFamily: "monospace",
    marginTop: 4,
  },
  rowCheckEmpty: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
  },
  webScrim: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  webSheet: {
    backgroundColor: C_SURFACE_ELEVATED,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    maxHeight: "80%",
  },
});
